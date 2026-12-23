import AcademyHome from "@/pages/academy/AcademyHome";

/**
 * Business Suite Academy entrance.
 * Its existing route remains protected by BusinessSuiteGate.
 * All Academy content and presentation live in AcademyHome.
 */
export default function AcademyLandingPage() {
  return <AcademyHome businessEntry />;
}
