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
    reasons: List[str] = []

    index = req.default_index
    if re.search(r"\bsensex\b|सेंसेक्स", lower):
        index = "SENSEX"
    elif re.search(r"\bnifty(?:\s*50)?\b|निफ्टी", lower):
        index = "NIFTY 50"

    strike_matches = re.findall(r"(\d{4,5})\s*(?:\b(?:ce|pe|call|put)\b|कॉल|पुट)", lower)
    strike = int(strike_matches[-1]) if strike_matches else None

    opt_matches = re.findall(r"\b(?:ce|pe|call|put)\b|कॉल|पुट", lower)
    has_ce = bool(re.search(r"\b(ce|call)\b|कॉल", lower))
    has_pe = bool(re.search(r"\b(pe|put)\b|पुट", lower))
    is_correction = bool(re.search(r"\b(correction|sorry|nahi\s*nahi|instead)\b", lower))
    opt_type = None
    if has_ce and not has_pe:
        opt_type = "CE"
    elif has_pe and not has_ce:
        opt_type = "PE"
    elif has_ce and has_pe and is_correction and opt_matches:
        opt_type = "PE" if re.search(r"pe|put|पुट", opt_matches[-1]) else "CE"

    above_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:ke\s*upar|upar|के\s*ऊपर)", lower)
    if not above_match:
        above_match = re.search(r"\b(?:above|over)\s*(\d+(?:\.\d+)?)", lower)
    entry_premium = float(above_match.group(1)) if above_match else None
    entry_condition = f"ABOVE {entry_premium}" if entry_premium is not None else None

    if re.search(r"\b(cost\s*to\s*cost|breakeven|break\s*even)\b|कॉस्ट\s*टू\s*कॉस्ट", lower):
        action = "MOVE_SL_BREAKEVEN"
        status = "VALID"
    elif re.search(
        r"\b(half\s*quantity\s*book|half\s*book|50%\s*book|partial\s*exit)\b|आधा\s*(?:क्वांटिटी\s*)?बुक",
        lower,
    ):
        action = "PARTIAL_EXIT"
        status = "VALID"
    elif re.search(r"\b(cancel\s*pending|order\s*cancel|cancel\s*karo)\b|कैंसल\s*करो", lower):
        action = "CANCEL_ORDER"
        status = "VALID"
    elif re.search(r"\b(exit\s*all|sab\s*exit|full\s*exit)\b|सब\s*एग्जिट", lower):
        action = "EXIT"
        status = "VALID"
    elif re.search(
        r"\b(mat\s*lena|mat\s*lo|avoid|skip|don't\s*buy|wait\s*karo)\b|मत\s*लेना|अभी\s*नहीं",
        lower,
    ):
        action = "WAIT"
        status = "REJECTED_NEGATION"
        reasons.append("Negation or explicit wait directive detected.")
    elif has_ce and has_pe or re.search(r"\b(ya\s*phir|either|maybe)\b", lower):
        action = "COMMENTARY_ONLY"
        status = "AMBIGUOUS"
        reasons.append("Ambiguous alternatives detected.")
    elif re.search(r"\b(lag\s*raha|looks|bullish|bearish)\b|लग\s*रहा", lower) and not re.search(
        r"\b(buy|kharid|lena|sell|exit|book|sl)\b|खरीद|बेच|बुक", lower
    ):
        action = "COMMENTARY_ONLY"
        status = "NON_EXECUTABLE_COMMENTARY"
        reasons.append("General market commentary is non-executable.")
    elif re.search(r"\b(buy|kharid|lena|le\s*lo)\b|खरीद|ले\s*लो", lower):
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
