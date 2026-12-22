import StudioCareTeam, { type StudioCareTeamProps } from "@/components/pro/StudioCareTeam";

export default function PhysicianCareTeamPage({ adapter, notice }: Pick<StudioCareTeamProps, "adapter" | "notice"> = {}) {
  return <StudioCareTeam workspace="clinician" adapter={adapter} notice={notice} />;
}
