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
  description = "Who hears about the budget."
  type        = string
}

variable "monthly_budget" {
  description = "The most that a month should cost, in USD."
  type        = number
  default     = 10
}
