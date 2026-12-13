import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { PluginMarketplaceEntry } from "@rakazo/contracts";
import {
  filterSkillDirectoryResults,
  installedPluginSelection,
  pluginSkillCount,
  skillDirectoryQuery,
  skillPacks,
} from "@rakazo/core";
import {
  findInstalledSkillPack,
  installedSkillPacks,
  matchesInstalledSkillPack,
} from "@rakazo/core/app-catalog";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
  SectionHeading,
  Spinner,
} from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, LayoutTemplate, X } from "lucide-react";
import { useState } from "react";
import { useSpaceQueries } from "../../lib/query/query";
import { AgentSkills } from "../../pages/space/KnowledgeSection";
import type { PluginSelection } from "./plugin-marketplace";
import {
  InstalledSkillPackDetail,
  PluginDetail,
  PluginLogo,
  PluginRow,
  pluginSelection,
  ROW_HOVER,
} from "./plugin-marketplace";

const NO_ENTRIES: PluginMarketplaceEntry[] = [];
const NO_SERVERS: never[] = [];
const NOT_ASSIGNED = new Set<string>();

/** Your skills in this space, the skills plugins added, and skill packs to browse. */
export function SkillsDialog({
  onClose,
  onOpenTemplates,
  onCreateWithChat,
}: {
  onClose: () => void;
  onOpenTemplates?: () => void;
  onCreateWithChat?: () => void;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [directoryTerm, setDirectoryTerm] = useState("");
  const [selection, setSelection] = useState<PluginSelection | string | null>(null);
  const [importing, setImporting] = useState(false);
  const [gitSource, setGitSource] = useState("");
  const catalog = useQuery({
    ...queries.marketplace.catalog.queryOptions({ input: { query: "" } }),
    staleTime: (q) => (q.state.data?.unavailableRegistries.length ? 0 : 60_000),
    refetchOnMount: true,
  });
  const directorySearch = skillDirectoryQuery(query, directoryTerm);
  const directory = useQuery({
    ...queries.marketplace.skillDirectorySearch.queryOptions({
      input: { query: directorySearch.term },
    }),
    enabled: directorySearch.requested,
    staleTime: 60_000,
    retry: false,
  });
  const installsRead = queries.capabilities.list.queryOptions();
  const installs = useQuery(installsRead);
  const entries = catalog.data?.entries ?? NO_ENTRIES;
  const packs = skillPacks(entries, query);
  const localSources = new Set(packs.map((entry) => entry.installedSource.toLowerCase()));
  const directoryResults = directorySearch.requested
    ? filterSkillDirectoryResults(directory.data?.results ?? [], localSources)
    : [];
  const waitingForDirectory = directorySearch.requested && directory.isFetching;
  const pluginInstalls = (installs.data ?? []).filter((row) => row.kind === "plugin");
  const skillsRead = queries.agentSkills.list.queryOptions();
  const skills = useQuery(skillsRead);
  const installedPacks = installedSkillPacks(pluginInstalls, skills.data);
  const skillSets = installedPacks.filter((pack) => matchesInstalledSkillPack(pack, query));

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queries.capabilities.key() }),
      queryClient.invalidateQueries({ queryKey: queries.agentSkills.key() }),
    ]);
  }

  function back(onBack: () => void) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="-ms-2 text-muted-foreground"
        aria-label={t`Back`}
        onClick={onBack}
      >
        <ChevronLeft />
      </Button>
    );
  }

  function content() {
    if (typeof selection === "string") {
      const pack = findInstalledSkillPack(installedPacks, selection);
      return pack ? (
        <InstalledSkillPackDetail
          key={selection}
          pack={pack}
          onBack={() => setSelection(null)}
          onRemoved={async (updated) => {
            await refresh();
            // A successful write stays applied when a subsequent read fails.
            if (queryClient.getQueryState(installsRead.queryKey)?.status === "error") {
              queryClient.setQueryData(installsRead.queryKey, (rows) =>
                rows?.flatMap((row) => (row.id === selection ? (updated ? [updated] : []) : [row])),
              );
            }
            if (queryClient.getQueryState(skillsRead.queryKey)?.status === "error") {
              queryClient.setQueryData(skillsRead.queryKey, (rows) =>
                rows?.filter((row) => row.installId !== selection),
              );
            }
            setSelection((current) => (current === selection ? null : current));
          }}
        />
      ) : (
        <div className="flex items-center gap-2">
          {back(() => setSelection(null))}
          <Trans>This skill pack is no longer installed.</Trans>
        </div>
      );
    }
    if (selection)
      return (
        <PluginDetail
          key={selection.installId ?? selection.installedSource}
          selection={selection}
          installs={pluginInstalls}
          servers={NO_SERVERS}
          assigned={NOT_ASSIGNED}
          skillsOnly
          onBack={() => setSelection(null)}
          onChanged={refresh}
        />
      );
    if (importing)
      return (
        <div data-testid="skills-git-import" className="max-w-xl space-y-6">
          <div className="flex items-center gap-2">
            {back(() => setImporting(false))}
            <SectionHeading as="h2" variant="heading">
              <Trans>From GitHub</Trans>
            </SectionHeading>
          </div>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              const source = gitSource.trim().replace(/\/$/, "");
              if (!source) return;
              setSelection({
                source,
                installedSource: source,
                name: source.split("/").pop() ?? source,
              });
            }}
          >
            <Field>
              <FieldLabel htmlFor="skills-git-url">
                <Trans>Plugin GitHub URL</Trans>
              </FieldLabel>
              <Input
                id="skills-git-url"
                value={gitSource}
                onChange={(event) => setGitSource(event.target.value)}
                placeholder="https://github.com/owner/plugin"
                maxLength={2048}
                autoFocus
              />
            </Field>
            <Button type="submit" disabled={!gitSource.trim()}>
              <Trans>Preview</Trans>
            </Button>
          </form>
        </div>
      );
    return (
      <div className="space-y-8">
        <section data-testid="your-skills">
          <h3 className="mb-2 text-body font-medium text-muted-foreground">
            <Trans>Your skills</Trans>
          </h3>
          <AgentSkills onCreateWithChat={onCreateWithChat} />
        </section>
        <Input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setDirectoryTerm("");
          }}
          aria-label={t`Search skills`}
          placeholder={t`Search skills`}
          maxLength={200}
          size="xl"
        />
        {installs.isLoadingError ? (
          <div
            role="alert"
            className="mx-2.5 flex flex-wrap items-center gap-3 text-body text-muted-foreground"
          >
            <Trans>Could not load installed skill packs.</Trans>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void installs.refetch({ cancelRefetch: false })}
            >
              <Trans>Retry</Trans>
            </Button>
          </div>
        ) : null}
        {skillSets.length ? (
          <section data-testid="plugin-skill-sets">
            <h3 className="mb-2 text-body font-medium text-muted-foreground">
              <Trans>Installed packs</Trans>
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {skillSets.map(({ install, kind, skillCount }) => (
                <button
                  key={install.id}
                  type="button"
                  data-testid="plugin-skill-set"
                  onClick={() => setSelection(install.id)}
                  className={`flex min-w-0 items-center gap-3 rounded-xl px-2.5 py-2 text-start focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${ROW_HOVER}`}
                >
                  <PluginLogo name={install.name} fallbackIcon="skill" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body-lg font-medium">{install.name}</span>
                    {skillCount !== null || kind === "mixed" || install.organization ? (
                      <span className="flex flex-wrap gap-x-2 text-body-sm text-muted-foreground">
                        {skillCount === null ? null : (
                          <span>
                            <Plural value={skillCount} one="# skill" other="# skills" />
                          </span>
                        )}
                        {kind === "mixed" ? (
                          <span>
                            <Trans>Integration</Trans>
                          </span>
                        ) : null}
                        {install.organization ? (
                          <span>
                            <Trans>Organization</Trans>
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
        <section data-testid="skill-packs-section">
          {catalog.isPending ? (
            <div className="grid place-items-center py-10">
              <Spinner className="size-5 text-muted-foreground" aria-label={t`Loading…`} />
            </div>
          ) : null}
          {catalog.error || catalog.data?.unavailableRegistries.length ? (
            <div
              role="alert"
              className="mb-4 flex items-center gap-3 text-body text-muted-foreground"
            >
              <Trans>Some plugins could not be loaded.</Trans>
              <Button variant="outline" size="sm" onClick={() => void catalog.refetch()}>
                <Trans>Retry</Trans>
              </Button>
            </div>
          ) : null}
          <div data-testid="skill-packs" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {packs.map((entry) => {
              const pack = pluginSelection(entry);
              return (
                <PluginRow
                  key={entry.id}
                  name={entry.displayName}
                  description={entry.description}
                  logo={entry.logo}
                  site={pack.site}
                  category={entry.category}
                  fallbackIcon="skill"
                  installed={pluginInstalls.some((row) => row.source === entry.installedSource)}
                  onOpen={() => setSelection(pack)}
                />
              );
            })}
          </div>
          {!catalog.isPending &&
          !catalog.error &&
          !catalog.data?.unavailableRegistries.length &&
          directorySearch.term !== "" &&
          packs.length === 0 &&
          skillSets.length === 0 &&
          directoryResults.length === 0 &&
          !waitingForDirectory &&
          !(directorySearch.requested && directory.isError) ? (
            <p role="status" className="text-muted-foreground/80">
              <Trans>No skills match your search.</Trans>
            </p>
          ) : null}
          {directorySearch.requested && directory.isError && !waitingForDirectory ? (
            <p role="status" className="mt-4 text-center text-body text-muted-foreground">
              <Trans>Could not search skills.sh.</Trans>
            </p>
          ) : null}
          {directoryResults.length ? (
            <div data-testid="skill-directory-results" className="mt-6">
              <SectionHeading as="h4" className="mb-1">
                skills.sh
              </SectionHeading>
              <p className="mb-2 text-body-sm text-muted-foreground">
                <Trans>Not reviewed by Rakazo. Review the source before adding.</Trans>
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {directoryResults.map((entry) => {
                  const existing = pluginInstalls.find(
                    (row) =>
                      pluginSkillCount(row) !== 0 &&
                      row.source.toLowerCase() === entry.source.toLowerCase(),
                  );
                  return (
                    <PluginRow
                      key={entry.id}
                      name={entry.name}
                      description={entry.repository}
                      fallbackIcon="skill"
                      installed={Boolean(existing)}
                      onOpen={() =>
                        setSelection(
                          existing
                            ? installedPluginSelection(existing, entries)
                            : {
                                source: entry.source,
                                installedSource: entry.source,
                                name: entry.name,
                              },
                        )
                      }
                    />
                  );
                })}
              </div>
            </div>
          ) : null}
          {directorySearch.eligible &&
          (!directorySearch.requested || directory.isError || waitingForDirectory) ? (
            <div className="mt-4 flex justify-center">
              <Button
                variant="outline"
                size="sm"
                disabled={waitingForDirectory}
                onClick={() => {
                  if (directorySearch.requested) void directory.refetch();
                  else setDirectoryTerm(directorySearch.term);
                }}
              >
                {waitingForDirectory ? (
                  <Trans>Searching…</Trans>
                ) : (
                  <Trans>Search skills.sh for “{directorySearch.term}”</Trans>
                )}
              </Button>
            </div>
          ) : null}
        </section>
      </div>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent showCloseButton={false} size="xl" className="bg-card">
        <DialogHeader className="shrink-0 flex-row items-start justify-between border-b border-border/50 px-8 pt-7 pb-4">
          <DialogTitle className="text-heading2 text-foreground">
            <Trans>Skills</Trans>
          </DialogTitle>
          <div className="flex items-center gap-2">
            {!selection && !importing && onOpenTemplates ? (
              <Button
                variant="ghost"
                size="sm"
                data-testid="open-bot-templates"
                onClick={onOpenTemplates}
              >
                <LayoutTemplate />
                <Trans>Templates</Trans>
              </Button>
            ) : null}
            {!selection && !importing ? (
              <Button variant="ghost" size="sm" onClick={() => setImporting(true)}>
                <Trans>From GitHub</Trans>
              </Button>
            ) : null}
            <DialogClose
              render={<Button variant="ghost" size="icon-sm" aria-label={t`Close skills`} />}
            >
              <X />
            </DialogClose>
          </div>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-8 pt-5 pb-8">{content()}</div>
      </DialogContent>
    </Dialog>
  );
}
