import fs from "node:fs";
import path from "node:path";

const read = (file: string) => fs.readFileSync(path.resolve(file), "utf8");

describe("Unified Professional Studio — Phase 1", () => {
  test("Trainer and Physician Pro Portals delegate to shared StudioPortal with orange-and-black styling", () => {
    const shared = read("client/src/components/pro/StudioPortal.tsx");
    const trainer = read("client/src/pages/ProPortal.tsx");
    const physician = read("client/src/pages/pro/PhysicianPortal.tsx");

    expect(trainer).toContain('StudioPortal');
    expect(trainer).toContain('workspace="trainer"');
    expect(physician).toContain('StudioPortal');
    expect(physician).toContain('workspace="clinician"');

    expect(shared).toContain("via-orange-600");
    expect(shared).not.toContain("via-indigo-600");
    expect(shared).toContain('"/pro/clients"');
    expect(shared).toContain('"/pro/physician-clients"');
  });

  test("Trainer and Physician Care Team pages delegate to shared StudioCareTeam with Trainer reference layout", () => {
    const shared = read("client/src/components/pro/StudioCareTeam.tsx");
    const trainer = read("client/src/pages/care-team/TrainerCareTeam.tsx");
    const physician = read("client/src/pages/care-team/PhysicianCareTeam.tsx");

    expect(trainer).toContain('workspace="trainer"');
    expect(physician).toContain('workspace="clinician"');
    expect(shared).toContain("via-orange-600");
    expect(shared).toContain("<WalkthroughPageButton />");
    expect(shared).toContain('"/pro/clients"');
    expect(shared).toContain('"/pro/physician-clients"');
    // Synthetic isolation preserved: an adapter replaces every live call
    expect(shared).toContain("if (adapter) return;");
  });

  test("Client Folder preserves read-only snapshots, messaging/audio/video and private notes, without nutrition write controls", () => {
    const folder = read("client/src/components/pro/ProClientFolderModal.tsx");

    // Nutrition management write controls moved out of Client Folder
    expect(folder).not.toContain("CycleProtocolControl");
    expect(folder).not.toMatch(/method:\s*["']PUT["']/);
    expect(folder).not.toContain("Assign Protocol");
    expect(folder).not.toContain("Remove Protocol");

    // Read-only snapshots and interactive messaging/notes preserved
    expect(folder).toContain("<StudioMetricsSnapshot");
    expect(folder).toContain("<ProClientComplianceSnapshot");
    expect(folder).toContain("<ProClientProgramHistory");
    expect(folder).toContain("<ProClientWeightSnapshot");
    expect(folder).toContain("<ProBloodGlucosePanel");
    expect(folder).toContain("<ProClientLabsSnapshot");
    expect(folder).toContain("<ProNutritionStrategyCard");
    expect(folder).toContain("<StudioVideoMessageComposer");
    expect(folder).toContain("handleSaveNote");
  });

  test("CycleProtocolControl is mounted in both Trainer and Clinician client dashboards", () => {
    const trainerDashboard = read("client/src/pages/pro/TrainerClientDashboard.tsx");
    const clinicianDashboard = read("client/src/pages/pro/ClinicianClientDashboard.tsx");

    expect(trainerDashboard).toContain("<CycleProtocolControl");
    expect(clinicianDashboard).toContain("<CycleProtocolControl");
    // Clinician dashboard retains physician GLP-1 protocol persistence
    expect(clinicianDashboard).toContain("/api/pro/glp1-protocol/");
  });

  test("DevelopmentPhysicianStudio uses shared components without duplicate nav or misplaced dashboard invites/messages", () => {
    const adapter = read("client/src/components/pro/DevelopmentPhysicianStudio.tsx");

    expect(adapter).toContain("StudioPortal");
    expect(adapter).toContain("StudioCareTeam");
    expect(adapter).toContain("ProClients");
    expect(adapter).toContain("DevelopmentPatientFolder");
    expect(adapter).toContain("ClinicianClientDashboard");

    // Duplicate nav bar removed from notice
    expect(adapter).not.toContain(">Portal</button>");
    expect(adapter).not.toContain(">Clients</button>");

    // Misplaced dashboard read-only messages removed (messages live in DevelopmentPatientFolder)
    expect(adapter).not.toContain("Test messages (read-only)");
    expect(adapter).not.toContain("getDemoMessages");

    // Safety notice & isolation retained
    expect(adapter).toContain('t("studioConnectionCopy.syntheticOnly")');
    expect(adapter).toContain('t("studioConnectionCopy.isolationNotice")');

    const en = JSON.parse(read("client/src/i18n/locales/en.json")).studioConnectionCopy;
    const es = JSON.parse(read("client/src/i18n/locales/es.json")).studioConnectionCopy;

    expect(en.syntheticOnly).toBe("Development · Synthetic patients only");
    expect(es.syntheticOnly).toBe("Desarrollo · Solo pacientes ficticios");
    expect(en.isolationNotice).toContain("Live patients, shared records, credentials, and billing remain inaccessible");
    expect(es.isolationNotice).toContain("No se puede acceder a pacientes reales, registros compartidos, credenciales ni facturación");
    expect(en.testUnavailable).toBe("Not available in the Development test workspace");
    expect(es.testUnavailable).toBe("No disponible en el espacio de prueba de desarrollo");
    expect(adapter).toContain("Acknowledge synthetic-only use");
    expect(adapter).toContain("authorizedDevelopmentStudio");
  });
});
