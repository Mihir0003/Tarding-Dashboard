import re
from typing import List, Optional
from pydantic import BaseModel


class TranscriptExtractionRequest(BaseModel):
    text: str
    default_index: Optional[str] = None


class TranscriptExtractionResult(BaseModel):
    action: str
    index: Optional[str]
    strike: Optional[int]
    option_type: Optional[str]
    entry_premium: Optional[float]
    entry_condition: Optional[str]
    validation_status: str
    rejection_reasons: List[str]
    evidence_excerpt: str


def extract_instruction_from_text(req: TranscriptExtractionRequest) -> TranscriptExtractionResult:
    text = req.text.strip()
    lower = text.lower()
    reasons: list[str] = []

    index = req.default_index
    if re.search(r"\bsensex\b", lower):
        index = "SENSEX"
    elif re.search(r"\bnifty(?:\s*50)?\b", lower):
        index = "NIFTY 50"

    strike_match = re.search(r"\b(\d{4,5})\s*(?:ce|pe|call|put)\b", lower)
    strike = int(strike_match.group(1)) if strike_match else None

    opt_type = None
    if re.search(r"\b(ce|call)\b", lower):
        opt_type = "CE"
    elif re.search(r"\b(pe|put)\b", lower):
        opt_type = "PE"

    above_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:ke\s*upar|upar)", lower)
    if not above_match:
        above_match = re.search(r"\b(?:above|over)\s*(\d+(?:\.\d+)?)", lower)
    entry_premium = float(above_match.group(1)) if above_match else None
    entry_condition = f"ABOVE {entry_premium}" if entry_premium is not None else None

    if re.search(r"\b(cost\s*to\s*cost|breakeven|break\s*even)\b", lower):
        action = "MOVE_SL_BREAKEVEN"
        status = "VALID"
    elif re.search(r"\b(half\s*quantity\s*book|half\s*book|50%\s*book|partial\s*exit)\b", lower):
        action = "PARTIAL_EXIT"
        status = "VALID"
    elif re.search(r"\b(mat\s*lena|mat\s*lo|avoid|skip|don't\s*buy|wait\s*karo)\b", lower):
        action = "WAIT"
        status = "REJECTED_NEGATION"
        reasons.append("Negation or explicit wait directive detected.")
    elif re.search(r"\b(lag\s*raha|looks|bullish|bearish)\b", lower) and not re.search(
        r"\b(buy|kharid|lena|sell|exit|book|sl)\b", lower
    ):
        action = "COMMENTARY_ONLY"
        status = "NON_EXECUTABLE_COMMENTARY"
        reasons.append("General market commentary is non-executable.")
    elif re.search(r"\b(buy|kharid|lena|le\s*lo)\b", lower):
        action = "BUY"
        if not index:
            reasons.append("Index missing.")
        if not strike:
            reasons.append("Strike missing.")
        if not opt_type:
            reasons.append("Option type missing.")
        if entry_premium is None:
            reasons.append("Entry price/condition missing.")
        status = "INCOMPLETE" if reasons else "VALID"
    else:
        action = "COMMENTARY_ONLY"
        status = "NON_EXECUTABLE_COMMENTARY"
        reasons.append("No actionable instruction recognized.")

    return TranscriptExtractionResult(
        action=action,
        index=index,
        strike=strike,
        option_type=opt_type,
        entry_premium=entry_premium,
        entry_condition=entry_condition,
        validation_status=status,
        rejection_reasons=reasons,
        evidence_excerpt=text,
    )
