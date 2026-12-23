import {
  listArchivedOrganizationIds,
  OrganizationArchiveUnavailableError,
  setOrganizationArchived,
} from "../services/organizationArchiveService";

jest.mock("../db", () => ({ db: {} }));
jest.mock("../services/organizationWorkspaceService", () => ({
  discoverAuthorizedWorkspaces: jest.fn(),
  WorkspaceContextError: class extends Error {},
}));

const missingTable = Object.assign(new Error("missing"), { cause: { code: "42P01" } });
const discover = jest.fn(async () => [{ id: "org-1" }]) as any;

describe("organization archiving", () => {
  it("reports unavailable, without failing, before the table exists", async () => {
    const database = { execute: jest.fn().mockRejectedValue(missingTable) };
    await expect(listArchivedOrganizationIds("u1", database))
      .resolves.toEqual({ available: false, organizationIds: [] });
    await expect(setOrganizationArchived("u1", "org-1", true, database, discover))
      .rejects.toBeInstanceOf(OrganizationArchiveUnavailableError);
  });

  it("does not hide other database failures", async () => {
    const database = { execute: jest.fn().mockRejectedValue(new Error("down")) };
    await expect(listArchivedOrganizationIds("u1", database)).rejects.toThrow("down");
  });

  it("refuses to archive an organization the account cannot see", async () => {
    const database = { execute: jest.fn() };
    await expect(setOrganizationArchived("u1", "org-2", true, database, discover)).rejects.toThrow();
    expect(database.execute).not.toHaveBeenCalled();
  });
});
