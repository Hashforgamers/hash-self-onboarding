// Maps form validation messages to analytics-safe field names and error types.
// The message text itself is never sent to analytics.

const RULES: Array<[RegExp, string, string]> = [
  [/^Enter owner name before/i, "owner_name", "required"],
  [/^Owner name must be at least/i, "owner_name", "too_short"],
  [/^Owner name should contain/i, "owner_name", "invalid_format"],
  [/^Enter owner email/i, "owner_email", "required"],
  [/^Valid owner email/i, "owner_email", "invalid_format"],
  [/10-digit owner phone|^Phone number must be 10/i, "owner_phone", "invalid_format"],
  [/^Enter OTP/i, "otp", "required"],
  [/verify owner email with OTP/i, "otp", "not_verified"],
  [/^Cafe name is too long/i, "cafe_name", "too_long"],
  [/^Cafe name/i, "cafe_name", "too_short"],
  [/^Address is required/i, "address", "required"],
  [/^Address must be/i, "address", "too_short"],
  [/^City and state are required/i, "city_state", "required"],
  [/^City\/state/i, "city_state", "too_short"],
  [/^Pincode/i, "pincode", "invalid_format"],
  [/^Latitude and longitude are required/i, "location", "required"],
  [/^Latitude\/longitude is invalid/i, "location", "invalid"],
  [/^Website/i, "website", "invalid_format"],
  [/^At least one console/i, "inventory", "required"],
  [/^Rate per slot is required/i, "inventory_rate", "required"],
  [/console quantity|Console quantity/i, "inventory", "invalid"],
  [/^Rate per slot/i, "inventory_rate", "invalid"],
  [/^Capacity per setup|^Play area|^Input mode|^Controller policy/i, "inventory_config", "invalid"],
  [/operating day must be open/i, "schedule", "required"],
  [/^Slot duration|opening and closing time|Open and close time/i, "schedule", "invalid"],
  [/business registration document type/i, "business_registration_type", "required"],
  [/^Business registration number/i, "business_registration_number", "required"],
  [/owner identity proof type/i, "owner_proof_type", "required"],
  [/^Owner proof number/i, "owner_proof_number", "too_short"],
  [/^Notes can be/i, "notes", "too_long"],
  [/upload all required documents/i, "documents", "required"],
  [/amenity/i, "amenities", "required"]
]

export function classifyValidationError(message: string): { field_name: string; error_type: string } {
  const fileMatch = /^(Invalid file type|File too large) for ([a-z_]+)/i.exec(message)
  if (fileMatch) {
    return {
      field_name: `document_${fileMatch[2].toLowerCase()}`,
      error_type: fileMatch[1].toLowerCase().startsWith("invalid") ? "invalid_type" : "too_large"
    }
  }
  for (const [pattern, field, type] of RULES) {
    if (pattern.test(message)) return { field_name: field, error_type: type }
  }
  return { field_name: "unknown", error_type: "other" }
}

/** Coarse, value-free classification of a failed request. */
export function httpErrorType(status: number) {
  if (status === 409) return "conflict"
  if (status === 413) return "payload_too_large"
  if (status === 429) return "rate_limited"
  if (status >= 500) return "server_error"
  if (status >= 400) return "rejected"
  return "unknown"
}
