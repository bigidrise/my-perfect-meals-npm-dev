import { createSingleFlight } from "@/lib/singleFlight";

describe("single-flight requests", () => {
  it("shares one in-flight operation across concurrent callers", async () => {
    let resolveRequest!: (value: string) => void;
    const operation = jest.fn(
      () =>
        new Promise<string>(resolve => {
          resolveRequest = resolve;
        }),
    );
    const singleFlight = createSingleFlight<string>();

    const first = singleFlight.run(operation);
    const second = singleFlight.run(operation);

    expect(second).toBe(first);
    expect(operation).toHaveBeenCalledTimes(1);

    resolveRequest("profile");
    await expect(first).resolves.toBe("profile");
  });

  it("allows a later explicit refresh after the first request settles", async () => {
    const operation = jest
      .fn<Promise<string>, []>()
      .mockResolvedValueOnce("first")
      .mockResolvedValueOnce("refreshed");
    const singleFlight = createSingleFlight<string>();

    await expect(singleFlight.run(operation)).resolves.toBe("first");
    await expect(singleFlight.run(operation)).resolves.toBe("refreshed");
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it("clears a failed request so callers can retry", async () => {
    const operation = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce("recovered");
    const singleFlight = createSingleFlight<string>();

    await expect(singleFlight.run(operation)).rejects.toThrow("offline");
    await expect(singleFlight.run(operation)).resolves.toBe("recovered");
  });
});
describe("post-save fresh requests", () => {
  it("waits for an earlier request and obtains fresh data", async () => {
    const singleFlight = createSingleFlight<string>();
    let resolveEarlier!: (value: string) => void;

    const earlier = singleFlight.run(
      () => new Promise<string>(resolve => {
        resolveEarlier = resolve;
      }),
    );

    const operation = jest.fn(async () => "updated-profile");
    const fresh = singleFlight.runFresh(operation);

    expect(operation).not.toHaveBeenCalled();

    resolveEarlier("old-profile");

    await expect(earlier).resolves.toBe("old-profile");
    await expect(fresh).resolves.toBe("updated-profile");
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("starts a fresh request even if the earlier request fails", async () => {
    const singleFlight = createSingleFlight<string>();
    let rejectEarlier!: (reason: Error) => void;

    const earlier = singleFlight.run(
      () => new Promise<string>((_, reject) => {
        rejectEarlier = reject;
      }),
    );

    const failure = expect(earlier).rejects.toThrow("offline");
    const operation = jest.fn(async () => "recovered-profile");
    const fresh = singleFlight.runFresh(operation);

    rejectEarlier(new Error("offline"));

    await failure;
    await expect(fresh).resolves.toBe("recovered-profile");
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("starts immediately when no earlier request exists", async () => {
    const singleFlight = createSingleFlight<string>();
    const operation = jest.fn(async () => "fresh-profile");

    await expect(singleFlight.runFresh(operation))
      .resolves.toBe("fresh-profile");

    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("serializes overlapping fresh requests without reusing earlier data", async () => {
    const singleFlight = createSingleFlight<string>();
    const operation = jest.fn()
      .mockResolvedValueOnce("first-update")
      .mockResolvedValueOnce("second-update");

    const first = singleFlight.runFresh(operation);
    const second = singleFlight.runFresh(operation);

    await expect(first).resolves.toBe("first-update");
    await expect(second).resolves.toBe("second-update");
    expect(operation).toHaveBeenCalledTimes(2);
  });
});
