import base64
import hashlib
from cryptography.fernet import Fernet


def _derive_fernet_key(secret: str) -> bytes:
    digest = hashlib.sha256(secret.encode("utf-8")).digest()
    return base64.urlsafe_b64encode(digest)


def encrypt_broker_token(raw_token: str, master_secret: str) -> str:
    if not master_secret or len(master_secret) < 12:
        raise ValueError("Master encryption secret must be at least 12 characters.")
    f = Fernet(_derive_fernet_key(master_secret))
    return f.encrypt(raw_token.encode("utf-8")).decode("utf-8")


def decrypt_broker_token(cipher_text: str, master_secret: str) -> str:
    if not master_secret or len(master_secret) < 12:
        raise ValueError("Master encryption secret must be at least 12 characters.")
    f = Fernet(_derive_fernet_key(master_secret))
    return f.decrypt(cipher_text.encode("utf-8")).decode("utf-8")
