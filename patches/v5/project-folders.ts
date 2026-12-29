// Android local project-folder adapter: reuse OpenBot's real folder-management service.
// No copy or move of project files; only the existing additionalFolders setting is changed.
import { realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, sep } from "node:path";
import type { AgentFolders } from "../main/agent-folders";
import { HttpError } from "../main/team-api/http-error";

function within(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep));
}

export function restrictProjectFolders(base: AgentFolders, configuredRoot = "/storage/emulated/0"): AgentFolders {
  async function rootPath() {
    const root = await realpath(configuredRoot).catch(() => null);
    if (!root || root === "/" || !(await stat(root).catch(() => null))?.isDirectory()) {
      throw new HttpError(503, "Android shared storage is not available. Grant Termux storage access first.");
    }
    return root;
  }
  async function accessible(path: string | null, allowRoot = false) {
    const root = await rootPath();
    if (path !== null && !isAbsolute(path)) throw new HttpError(400, "Choose an absolute project folder.");
    const target = path === null ? root : await realpath(path).catch(() => null);
    if (!target || !within(root, target) || (!allowRoot && target === root)) {
      throw new HttpError(403, "Choose a project folder inside Android shared storage.");
    }
    if (!(await stat(target).catch(() => null))?.isDirectory()) {
      throw new HttpError(404, "Project folder is not accessible.");
    }
    return { root, target };
  }
  return {
    ...base,
    async browse(path) {
      const { root, target } = await accessible(path, true);
      if (within(root + sep + "Android", target)) throw new HttpError(403,"Private Android folders cannot be browsed.");
      const result = await base.browse(target);
      if (!result) return null;
      // Do not offer links escaping shared storage or Android private app directories.
      const checked = await Promise.all(result.entries.map(async entry => {
        const actual = await realpath(entry.path).catch(() => null);
        return actual && within(root, actual) && !within(root + sep + "Android", actual) ? entry : null;
      }));
      return {
        ...result,
        parentPath: target === root ? null : dirname(target),
        home: root,
        volumes: [{name:"Shared storage",path:root}],
        entries: checked.filter((entry): entry is NonNullable<typeof entry> => entry !== null),
      };
    },
    async add(agentId, path, replace) {
      const { root, target } = await accessible(path);
      if (within(root + sep + "Android", target)) throw new HttpError(403,"Private Android folders cannot be linked.");
      return base.add(agentId, target, replace);
    },
    // Removing a stored link must work even if Android storage was disconnected.
    async exclude(agentId, path) {
      const { target } = await accessible(path);
      return base.exclude(agentId, target);
    }
  };
}
