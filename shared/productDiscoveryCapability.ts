/**
 * Approved customer-facing product discovery is available in every runtime.
 *
 * Release approval is not NODE_ENV, Vite mode, or deployment detection.
 * This capability grants no authentication, product eligibility, clinical
 * clearance, persistence, companion access, or unrelated experimental features.
 */
export function approvedProductDiscoveryEnabled(): boolean {
  return true;
}
