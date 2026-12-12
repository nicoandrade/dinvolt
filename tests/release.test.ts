import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
  isRegistryPropagationError,
  releaseMetadata,
  verifyRegistryArchive,
  waitForRegistry,
} from "../scripts/release.ts";

const manifest = { name: "dinvolt", version: "0.1.1" };
const release = { tag_name: "v0.1.1", prerelease: false };
const changelog = "## Unreleased\n\n## 0.1.1 - 2026-10-20\n";

test("publication is triggered only by a published GitHub release", () => {
  const workflow = Bun.YAML.parse(
    readFileSync(
      new URL("../.github/workflows/publish.yml", import.meta.url),
      "utf-8"
    )
  ) as { on: unknown };
  expect(workflow.on).toEqual({ release: { types: ["published"] } });
});

test("release versions must match the tag and a dated changelog entry", () => {
  expect(releaseMetadata(release, manifest, changelog)).toEqual({
    version: "0.1.1",
    npmTag: "latest",
  });
  expect(() =>
    releaseMetadata({ ...release, tag_name: "v0.1.2" }, manifest, changelog)
  ).toThrow("tag");
  expect(() => releaseMetadata(release, manifest, "## Unreleased")).toThrow(
    "CHANGELOG"
  );
  expect(() =>
    releaseMetadata(release, { ...manifest, name: "other" }, changelog)
  ).toThrow("package name");
});

test("prereleases use next and cannot silently replace stable latest", () => {
  const prerelease = { tag_name: "v0.2.0-beta.1", prerelease: true };
  const version = { name: "dinvolt", version: "0.2.0-beta.1" };
  const notes = "## 0.2.0-beta.1 - 2026-10-20\n";
  expect(releaseMetadata(prerelease, version, notes).npmTag).toBe("next");
  expect(() =>
    releaseMetadata({ ...prerelease, prerelease: false }, version, notes)
  ).toThrow("prerelease");
  expect(() =>
    releaseMetadata({ ...release, prerelease: true }, manifest, changelog)
  ).toThrow("prerelease");
});

test("release verification rejects a different published artifact", () => {
  const archive = {
    filename: "dinvolt-0.1.1.tgz",
    version: "0.1.1",
    integrity: "sha512-tested",
  };
  expect(() =>
    verifyRegistryArchive(archive, {
      version: "0.1.1",
      dist: { integrity: "sha512-tested" },
    })
  ).not.toThrow();
  expect(() =>
    verifyRegistryArchive(archive, {
      version: "0.1.1",
      dist: { integrity: "sha512-other" },
    })
  ).toThrow("archive differs");
  expect(() =>
    verifyRegistryArchive(archive, {
      version: "0.1.0",
      dist: { integrity: "sha512-tested" },
    })
  ).toThrow("version differs");
});

test("registry propagation retries missing versions but exposes CLI and authentication failures", () => {
  for (const code of ["ETARGET", "E404"]) {
    expect(
      isRegistryPropagationError(
        Object.assign(new Error("npm failed"), {
          stderr: `npm error code ${code}\nnpm error No matching version found for dinvolt@0.1.1`,
        })
      )
    ).toBe(true);
  }
  for (const code of ["E401", "E403", "EINTEGRITY"]) {
    expect(
      isRegistryPropagationError(
        Object.assign(new Error("npm failed"), {
          stderr: `npm error code ${code}`,
        })
      )
    ).toBe(false);
  }
  expect(isRegistryPropagationError(new Error("CLI version differs"))).toBe(
    false
  );
  expect(isRegistryPropagationError({ stderr: "npm error code ETARGET" })).toBe(
    false
  );
});

test("verification survives delayed metadata and a cached download 404 in the ninth minute", async () => {
  let elapsed = 0;
  await waitForRegistry(
    async () => {
      if (elapsed < 4 * 60_000) {
        return false;
      }
      if (elapsed < 9 * 60_000) {
        throw Object.assign(new Error("npm failed"), {
          stderr: "npm error code E404",
        });
      }
      return true;
    },
    () => elapsed,
    async (ms) => {
      expect(ms).toBe(10_000);
      elapsed += ms;
    }
  );
  expect(elapsed).toBe(9 * 60_000);
});

test("registry checks share a ten-minute deadline including request time", async () => {
  let elapsed = 0;
  await expect(
    waitForRegistry(
      async () => {
        elapsed += 2500;
        return false;
      },
      () => elapsed,
      async (ms) => {
        elapsed += ms;
      }
    )
  ).rejects.toThrow("10 minutes");
  expect(elapsed).toBe(600_000);
});

test("registry verification fails immediately on integrity errors", async () => {
  let attempts = 0;
  await expect(
    waitForRegistry(async () => {
      attempts += 1;
      throw Object.assign(new Error("integrity failure"), {
        stderr: "npm error code EINTEGRITY",
      });
    })
  ).rejects.toThrow("integrity failure");
  expect(attempts).toBe(1);
});
