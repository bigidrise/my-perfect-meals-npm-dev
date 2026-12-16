/**
 * Browser navigation boundary for validated organization checkout URLs.
 * Destination validation remains in OrganizationPaidContinuation.
 */
export function navigateOrganizationCheckout(url: string): void {
  window.location.assign(url);
}
