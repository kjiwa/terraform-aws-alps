output "dns_records" {
  description = "DNS records to publish: the certificate validation record and the CNAME from the host to the API Gateway domain, with fully qualified names."
  value = concat(
    [
      for option in aws_acm_certificate.this.domain_validation_options : {
        name    = trimsuffix(option.resource_record_name, ".")
        type    = option.resource_record_type
        content = trimsuffix(option.resource_record_value, ".")
        purpose = "certificate validation"
      }
    ],
    [
      {
        name    = var.host
        type    = "CNAME"
        content = aws_apigatewayv2_domain_name.this.domain_name_configuration[0].target_domain_name
        purpose = "webmail"
      },
    ],
  )
}

output "launch_url" {
  description = "URL that signs a person in to webmail through the portal's user pool."
  value       = "https://${var.host}/sso/start"
}

output "build_project_name" {
  description = "CodeBuild project that builds and deploys Alps; start the first build with it."
  value       = aws_codebuild_project.this.name
}

output "function_name" {
  description = "Name of the Alps Lambda function."
  value       = aws_lambda_function.this.function_name
}
