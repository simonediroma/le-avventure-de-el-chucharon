"""Utility condivise della pipeline del libro collaborativo."""
from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ED2 = ROOT / "edizione-2"          # 2ª edizione: riferimento per testo, stile, impaginazione
REGISTRY = ROOT / "book" / "registry.json"
MODEL = "claude-opus-5-5"

# Campi del form (Issue Form GitHub e worker usano gli stessi titoli ###)
FIELDS = {
    "nome_bambino": "Nome del bambino o della bambina",
    "eta": "Età",
    "aspetto": "Com'è fatto/a (aspetto e vestiti)",
    "pain_point": "Il problema da risolvere (pain point)",
    "gancio_messico": "Il gancio con il Messico",
    "genitori": "Chi accompagna il bambino",
    "aspetto_mamma": "Com'è la mamma (facoltativo)",
    "aspetto_papa": "Com'è il papà (facoltativo)",
    "altri_personaggi": "Altri personaggi (facoltativo)",
    "comicita_genitori": "La scena comica dei genitori",
    "ambientazione": "Dove si svolge la scena",
    "soluzione": "Come lo aiuta El Chucharito (facoltativo)",
    "autore": "Firma dell'autore della proposta",
}


def load_registry() -> dict:
    return json.loads(REGISTRY.read_text(encoding="utf-8"))


def save_registry(reg: dict) -> None:
    REGISTRY.write_text(json.dumps(reg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "bambino"


def parse_issue_body(body: str) -> dict:
    """Converte il body di un Issue Form (### Titolo\\n\\nvalore) in dict con chiavi FIELDS."""
    by_title = {}
    for block in re.split(r"^### ", body or "", flags=re.M)[1:]:
        title, _, value = block.partition("\n")
        value = value.strip()
        by_title[title.strip()] = "" if value == "_No response_" else value
    return {key: by_title.get(title, "") for key, title in FIELDS.items()}


# Chi è El Chucharon: stesse informazioni della sezione in homepage del sito.
# Usato nei prompt di validazione e di scrittura dei nuovi capitoli.
CHUCHARON = """EL CHUCHARON — chi è e cosa sa fare (canonico, da rispettare in ogni capitolo):
- È il ciuccio preferito di Elena. Lei lo perde nell'erba alta del parco e lui si sveglia con una missione:
  ritrovarla. Lungo la strada non riesce a non fermarsi ogni volta che un bambino è in difficoltà.
  Alla fine di ogni capitolo sparisce: la sua Elenita non è ancora lì, il viaggio continua.
- Aspetto: è un ciuccio. Il paradenti sembra un sombrero colorato, l'anello due baffi lunghi lunghi.
- SUPERPOTERI:
  1. VOLA: arriva in un baleno, attraversando parchi, case e cucine ("arrivò volando El Chucharon").
  2. SI TRASFORMA: sposta il sombrero sulle spalle e diventa El Chucharito (baffi su, occhi vispi, raggiante);
     da trasformato disegna nell'aria con il sombrero (arcobaleni, piramidi, magie) per risolvere il problema.
  3. I GRANDI NON LO VEDONO: solo i bambini si accorgono di lui; mamma e papà in quel momento guardano
     sempre da un'altra parte e non lo riconoscono mai come essere magico.
- Arriva quando un genitore, senza saperlo, dice una parola o una cosa "messicana".
- Canta sulle note de La Cucaracha: "El Chucharito, El Chucharito / ..." (una strofa diversa per ogni bambino).
- Parla un QUASI SPAGNOLO: mezzo italiano e mezzo spagnolo, con parole inventate, e si lamenta in modo musicale.
  Frasi tipiche (usane al massimo una o due per capitolo, o inventane di simili):
  "¿Dónde está Elenita?" · "¡Vamos a ver!" · "Yo soy muy stanchito… ai ai ai aiaiai…" ·
  "Me pare que es arivado el momento del Chucharito!" · "¡La mia Elenita! ¡Está aquí!"
"""


def book_context(max_chars: int = 80_000) -> str:
    """Contesto canonico: config, scheda di Chucharon e TESTO DELLA 2ª EDIZIONE (riferimento di stile)."""
    parts = [
        "## book.config.json\n" + (ROOT / "book.config.json").read_text(encoding="utf-8"),
        "## Personaggio: El Chucharon\n" + CHUCHARON,
        "## Testo della 2ª edizione (riferimento assoluto: voce, ritmo, lunghezza, convenzioni)\n"
        "Capitoli: cap1 Prologo (Elena perde il ciuccio), cap2 Leo, cap3 Sofia, cap4 Marco, cap5 Epilogo; "
        "eventuali capitoli successivi sono quelli della community.\n"
        + (ED2 / "testo.md").read_text(encoding="utf-8"),
    ]
    return "\n\n".join(parts)[:max_chars]


def existing_children() -> list[str]:
    return [c["child"] for c in load_registry()["chapters"]]


def get_client():
    import anthropic
    return anthropic.Anthropic()


def parse_structured(system: str, user: str, schema, effort: str = "high", max_tokens: int = 32000):
    """Chiamata Claude con output strutturato (Pydantic) + fallback lato server sui rifiuti."""
    client = get_client()
    # Streaming: obbligatorio per risposte lunghe (l'SDK rifiuta le chiamate non-streaming
    # che potrebbero superare i 10 minuti, es. max_tokens=64000 per un capitolo intero).
    with client.beta.messages.stream(
        model=MODEL,
        max_tokens=max_tokens,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={"effort": effort},
        system=[{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}],
        messages=[{"role": "user", "content": user}],
        output_format=schema,
    ) as stream:
        resp = stream.get_final_message()
    if resp.stop_reason == "refusal":
        raise RuntimeError(f"Claude ha rifiutato la richiesta: {resp.stop_details}")
    if resp.stop_reason == "max_tokens":
        raise RuntimeError("Risposta troncata (max_tokens)")
    parsed = getattr(resp, "parsed_output", None)
    if parsed is None:
        parsed = next((b.parsed_output for b in resp.content if getattr(b, "parsed_output", None) is not None), None)
    if parsed is None:
        raise RuntimeError("Risposta senza output strutturato")
    return parsed
