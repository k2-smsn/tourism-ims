variable "project" {
  description = "Starts every name and is the Project tag of every resource."
  type        = string
  default     = "tourism-aws"
}

variable "region" {
  description = "Where everything runs."
  type        = string
  default     = "ap-southeast-2"
}

variable "profile" {
  description = "The AWS CLI profile that belongs to this project."
  type        = string
}

variable "alert_email" {
  description = "Who hears about the budget and about work of the clock that failed."
  type        = string
}

variable "monthly_budget" {
  description = "The most that a month should cost, in USD."
  type        = number
  default     = 10
}

variable "site_url" {
  description = "The address of the website without a slash at the end. Links in emails start with it."
  type        = string
  default     = "https://not-known-yet.invalid"
}

variable "mail_from" {
  description = "The address that emails come from. AWS asks it for a confirmation."
  type        = string
}

variable "web_adapter_version" {
  description = "The version of the Lambda web adapter of AWS."
  type        = number
  default     = 30
}

variable "examples_start_over" {
  description = "Replaces everything in the database and all files with example data every hour. Only for a website where people try the system."
  type        = bool
  default     = false
}

variable "testers_password" {
  description = "The password of every example person except the administrator."
  type        = string
  default     = null
  sensitive   = true
  ephemeral   = true
}

variable "administrator_password" {
  description = "The password of the example administrator."
  type        = string
  default     = null
  sensitive   = true
  ephemeral   = true
}

variable "passwords_version" {
  description = "A higher number sends changed passwords to AWS."
  type        = number
  default     = 1
}
