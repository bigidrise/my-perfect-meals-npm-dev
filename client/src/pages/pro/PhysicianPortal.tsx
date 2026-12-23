import type { ReactNode } from "react";
import StudioPortal from "@/components/pro/StudioPortal";

export default function PhysicianPortal({
  studioHome = false,
  notice,
}: {
  studioHome?: boolean;
  notice?: ReactNode;
} = {}) {
  return (
    <StudioPortal
      workspace="clinician"
      studioHome={studioHome}
      notice={notice}
    />
  );
}
