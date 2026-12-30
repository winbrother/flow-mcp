#!/usr/bin/env node
// 0-credit verification suite for flow-mcp against a live signed-in Flow session.
// Usage:
//   node .agents/skills/flow-ui-audit/scripts/verify-tools.mjs [--full] [--project "<title>"]
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const full = args.includes("--full");
const projIdx = args.indexOf("--project");
const wantedProject = projIdx >= 0 ? args[projIdx + 1] : undefined;

const flowMod = await import(pathToFileURL(resolve("dist/flow.js")).href);
const { getFlowState, listProjects, openProject, listAssets, listCharacters, runGeneration, runImageEdit, trashAsset } = flowMod;

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

let startCredits;
try {
  // 1. listProjects
  const projects = await listProjects();
  record("flow_projects", projects.length > 0, `${projects.length} project(s)`);

  // 2. openProject
  const target = wantedProject || projects.find((p) => p.open)?.title || projects[0]?.title;
  if (!target) throw new Error("No Flow projects found to test.");
  const opened = await openProject(target);
  record("flow_open_project", Boolean(opened.id), `${opened.title} (${opened.id})`);

  // 3. getFlowState(true)
  const state = await getFlowState(true);
  startCredits = state.credits_remaining;
  record(
    "flow_status",
    state.signedIn && state.inProject && typeof state.credits_remaining === "number",
    `plan=${state.plan ?? "?"} credits=${state.credits_remaining} composer="${state.composer ?? ""}"`,
  );

  // 4. listCharacters
  const chars = await listCharacters();
  record("flow_characters", Array.isArray(chars), `${chars.length} character(s)`);

  // 5. listAssets
  const assets = await listAssets();
  record("flow_assets", Array.isArray(assets), `${assets.length} asset(s)`);

  // 6. Video quote guards (max_credits: 0 -> guarantees 0 credits spent!)
  for (const [label, params] of [
    ["video_quote (Omni 1.2 Flash 720p 6s)", { model: "Omni 1.2 Flash", resolution: "720p", duration: 6, aspect_ratio: "16:9" }],
    ["video_quote (Veo 3.1 - Lite 9:16)", { model: "Veo 3.1 - Lite", aspect_ratio: "9:16" }],
  ]) {
    let quoted = "";
    try {
      await runGeneration({
        id: "quote-check",
        status: "running",
        files: [],
        attempts: 1,
        createdAt: new Date().toISOString(),
        params: { prompt: "quote check only", type: "video", max_credits: 0, output_dir: tmpdir(), file_stem: "quote", ...params },
      });
    } catch (err) {
      quoted = err instanceof Error ? err.message : String(err);
    }
    const ok = /Flow quotes \d+ credits.*above max_credits=0/i.test(quoted);
    record(label, ok, quoted.split(".")[0]);
  }

  // 7. Optional --full: 0-credit Nano Banana image generate -> in-place image edit -> trash cleanup
  if (full) {
    const outDir = mkdtempSync(join(tmpdir(), "flow-mcp-audit-"));
    const genJob = {
      id: "audit-gen",
      status: "running",
      files: [],
      attempts: 1,
      createdAt: new Date().toISOString(),
      params: {
        prompt: "A brass lantern on a wooden table in soft candlelight, cinematic 35mm photograph.",
        type: "image",
        max_credits: 0,
        aspect_ratio: "21:9",
        resolution: "1k",
        thinking_level: "low",
        output_dir: outDir,
        file_stem: "audit-img",
      },
    };
    const genFiles = await runGeneration(genJob);
    const assetName = genJob.flow_assets?.[0];
    record("flow_generate (image, 0 credits)", genFiles.length > 0 && genJob.credits === 0, `${genFiles[0]} (${statSync(genFiles[0]).size} B), asset="${assetName}"`);

    if (assetName) {
      const editJob = {
        id: "audit-edit",
        status: "running",
        files: [],
        attempts: 1,
        createdAt: new Date().toISOString(),
        params: {
          prompt: "Add a small red ceramic teacup next to the lantern.",
          type: "image",
          max_credits: 0,
          edit_image_asset: assetName,
          resolution: "1k",
          thinking_level: "low",
          output_dir: outDir,
          file_stem: "audit-img-edited",
        },
      };
      const editFiles = await runImageEdit(editJob);
      record("flow_image_edit (0 credits)", editFiles.length > 0 && editJob.credits === 0, `${editFiles[0]} (${statSync(editFiles[0]).size} B)`);

      const trashed = await trashAsset(assetName);
      record("flow_trash (cleanup)", trashed.trashed === assetName, `trashed="${trashed.trashed}"`);
    }
  }

  // 8. Final credit-safety check
  const endState = await getFlowState(true);
  const unchanged = startCredits === undefined || endState.credits_remaining === startCredits;
  record("credits_unchanged", unchanged, `before=${startCredits} after=${endState.credits_remaining}`);
} catch (err) {
  record("unexpected_error", false, err instanceof Error ? err.message : String(err));
}

const failed = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
process.exit(failed.length ? 1 : 0);
