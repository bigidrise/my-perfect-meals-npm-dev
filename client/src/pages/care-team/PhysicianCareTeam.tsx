import type { ReactNode } from "react";
import StudioCareTeam from "@/components/pro/StudioCareTeam";

export default function PhysicianCareTeamPage({
  syntheticContent,
}: {
  syntheticContent?: ReactNode;
} = {}) {
  return <StudioCareTeam workspace="clinician" syntheticContent={syntheticContent} />;
}
