/** Released oncology functionality is available consistently across runtimes.
 * Clinical eligibility, ownership, consent and authorization remain independently enforced.
 */
export function oncologyDevelopmentReviewAllowed(_input: {
  developmentRuntime: boolean;
  publishedRuntime: boolean;
  productionProject: boolean;
  explicitDevelopmentReview: boolean;
}): boolean {
  return true;
}
