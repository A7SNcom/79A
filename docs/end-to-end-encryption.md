# Encryption

Hasa encrypts stored task content and attachments with per-user keys wrapped by a server key. HTTPS protects data in transit. This is **not end-to-end encryption**: the server operator can decrypt it. Account identifiers and operational metadata are not encrypted.

Back up the data, attachments, key database, and master key together in a private location. Test recovery. Losing the key database or master key makes encrypted data unrecoverable. Legacy passphrase-encrypted data still requires its original passphrase.
