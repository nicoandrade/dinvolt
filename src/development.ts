import { createHash } from "node:crypto";

export function developmentUrl(projectName: string) {
  // Match Portless's package-name normalization, including its DNS label limit.
  let name = projectName
    .toLowerCase()
    .replaceAll(/[^a-z0-9-]/gu, "-")
    .replaceAll(/-{2,}/gu, "-")
    .replaceAll(/^-+|-+$/gu, "");
  if (!name) {
    throw new Error(
      "A project name is required for the local development URL."
    );
  }
  if (name.length > 63) {
    const hash = createHash("sha256").update(name).digest("hex").slice(0, 6);
    name = `${name.slice(0, 56).replace(/-+$/u, "")}-${hash}`;
  }
  return `https://${name}.localhost`;
}

export const starterNodeMajor = "26";
export const starterNodeRange = `${starterNodeMajor}.x`;

export function checkDevelopmentRuntime(version = process.versions.node) {
  if (version.split(".")[0] !== starterNodeMajor) {
    throw new Error(
      `New projects use Node.js ${starterNodeRange}. Switch to Node.js ${starterNodeMajor} and run dinvolt create again.`
    );
  }
}
