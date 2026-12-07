# Alps wants a Fernet key: 32 random bytes in URL-safe base64. The key lives in
# state and in the function's environment.
resource "random_bytes" "login_key" {
  length = 32

  keepers = {
    v = var.login_key_version
  }
}
