# API Gateway's regional custom domain takes a certificate from its own region.
resource "aws_acm_certificate" "this" {
  domain_name       = var.host
  validation_method = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

# The validation record lives outside this module (see the dns_records output),
# so this waits for issuance instead of creating it.
resource "aws_acm_certificate_validation" "this" {
  certificate_arn = aws_acm_certificate.this.arn
}
