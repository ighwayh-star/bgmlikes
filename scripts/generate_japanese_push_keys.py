"""Create VAPID keys without touching existing credentials or environment files."""
from base64 import urlsafe_b64encode
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding,PublicFormat

def main():
    key=ec.generate_private_key(ec.SECP256R1())
    public=key.public_key().public_bytes(Encoding.X962,PublicFormat.UncompressedPoint)
    private=key.private_numbers().private_value.to_bytes(32,'big')
    print('JAPANESE_VAPID_PUBLIC_KEY='+urlsafe_b64encode(public).decode().rstrip('='))
    print('JAPANESE_VAPID_PRIVATE_KEY='+urlsafe_b64encode(private).decode().rstrip('='))
    print('# Keep the private key only on the server. Set JAPANESE_VAPID_EMAIL=mailto:your-address')

if __name__=='__main__': main()
