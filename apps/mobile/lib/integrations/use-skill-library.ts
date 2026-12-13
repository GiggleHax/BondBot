import type { CapabilityInstall, SkillDirectoryEntry } from "@rakazo/contracts";
import {
  filterSkillDirectoryResults,
  installedSkillPacks,
  matchesInstalledSkillPack,
  pluginSkillCount,
  skillDirectoryQuery,
} from "@rakazo/core";
import { rpcQuery } from "../query/query";
import { useScreenQuery } from "../query/screen-query";
import type { PluginParams } from "./plugin-marketplace";
import { installedPluginParams, skillPacks } from "./plugin-marketplace";

export function useSkillLibrary(query: string, directoryTerm: string) {
  const skills = useScreenQuery(rpcQuery("agentSkills/list"));
  const catalog = useScreenQuery(rpcQuery("marketplace/catalog", { query: "" }));
  const capabilities = useScreenQuery(rpcQuery("capabilities/list"));
  const directorySearch = skillDirectoryQuery(query, directoryTerm);
  const directory = useScreenQuery(
    rpcQuery("marketplace/skillDirectorySearch", { query: directorySearch.term }),
    { enabled: directorySearch.requested, onFocus: false, onForeground: false },
  );

  // Plugin skills are listed by their plugin, not one by one.
  const ownSkills = (skills.data ?? []).filter((skill) => skill.source !== "plugin");
  const entries = catalog.data?.entries ?? [];
  const partial = catalog.isError || Boolean(catalog.data?.unavailableRegistries.length);
  const state =
    catalog.isFetching && (!catalog.data || partial) ? "loading" : partial ? "partial" : "ready";

  const packs = skillPacks(entries, query);
  const localSources = new Set(packs.map((entry) => entry.installedSource.toLowerCase()));
  const directoryResults: SkillDirectoryEntry[] = directorySearch.requested
    ? filterSkillDirectoryResults(directory.data?.results ?? [], localSources)
    : [];
  const waitingForDirectory = directorySearch.requested && directory.isFetching;
  const installs = (capabilities.data ?? []).filter((row) => row.kind === "plugin");
  const installedPacks = installedSkillPacks(installs, skills.data);
  const browseInstalls = installs.filter((row) => pluginSkillCount(row) !== 0);
  const matchingPacks = installedPacks.filter((pack) => matchesInstalledSkillPack(pack, query));
  const installedSkillSources = new Set(
    browseInstalls.map((install) => install.source.toLowerCase()),
  );
  return {
    skills,
    catalog,
    capabilities,
    directorySearch,
    directory,
    ownSkills,
    state,
    packs,
    matchingPacks,
    installedSkillSources,
    waitingForDirectory,
    directoryResults,
    browseInstalls,
    entries,
    installedPackParams: (install: CapabilityInstall): PluginParams => ({
      ...installedPluginParams(install, entries),
      installedPack: "1",
      skillsOnly: "1",
    }),
  };
}
