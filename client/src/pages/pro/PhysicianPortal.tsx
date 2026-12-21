import type { ReactNode } from "react";
import StudioPortal from "@/components/pro/StudioPortal";

export default function PhysicianPortal({
  studioHome = false,
  syntheticContent,
}: {
  studioHome?: boolean;
  syntheticContent?: ReactNode;
} = {}) {
  return (
    <StudioPortal
      workspace="clinician"
      studioHome={studioHome}
      syntheticContent={syntheticContent}
    />
  );
}
