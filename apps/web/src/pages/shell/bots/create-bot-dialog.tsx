import { Trans, useLingui } from "@lingui/react/macro";
import type {
  BotAvatarSet,
  BotContextPreset,
  ComputerMode,
  ComputerStorageOverview,
  Space,
  ThinkingLevel,
} from "@rakazo/contracts";
import {
  BOT_AVATAR_SET_LIST,
  BOT_COLORS,
  BOT_NAME_MAX_LENGTH,
  COMPUTER_DISK_BYTES_PER_GIB,
  COMPUTER_DISK_DEFAULT_GB,
  COMPUTER_DISK_MAX_GB,
  COMPUTER_DISK_MIN_GB,
  formatStorageBytes,
  isIllustratedSet,
  parseWardrobe,
  wardrobeValue,
} from "@rakazo/contracts";
import type { ExistingBotLook, NewBotLook } from "@rakazo/core";
import {
  botModelState,
  chooseSpaceId,
  existingBotsForSpace,
  newBotLook,
  newBotLookInput,
  newBotPreviewIdentity,
  reseedBotLook,
} from "@rakazo/core";
import { localizeModelEntry } from "@rakazo/i18n/model-provider";
import { thinkingLevelLabel } from "@rakazo/i18n/thinking-level";
import {
  BotAvatar,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
  OptionSelect,
  Slider,
  Switch,
} from "@rakazo/ui-web";
import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { Check, Pencil } from "lucide-react";
import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { Notice } from "../../../components/Notice";
import type { NewBotVpnChoice } from "../../../components/vpn/CreateBotVpnField";
import { CreateBotVpnField } from "../../../components/vpn/CreateBotVpnField";
import { primeBotCreateAudio } from "../../../lib/fx/bot-create-sounds";
import { useSave, useSpaceQueries } from "../../../lib/query/query";
import type { RpcClient } from "../../../lib/query/rpc";
import { rpc, rpcForSpace } from "../../../lib/query/rpc";
import { errorText } from "../../../lib/query/user-error";
import { useMemberLimits } from "../../../lib/spaces/space-policy";
import { ChatModelPicker } from "../chat/chat-model-picker";
import { StorageBar } from "../computers/computer-storage-visuals";
import type { ComputerVpnController } from "../use-computer-vpn";
import { AvatarDownloadMenu } from "./avatar-download-menu";

const CREATE_BOT_MAX_QUANTITY = 4;
const QUANTITIES = [1, 2, 3, 4] as const;

export interface CreateBotDialogInput {
  name: string;
  color: string;
  /** Reserve the logo preview's persistent seed through creation and retries. */
  id?: string;
  /** The organic family the preview drew; omitted when a studio shape is picked. */
  avatarFamily?: number;
  /** Set when a style other than the account's was picked. */
  chosenAvatarSet?: BotAvatarSet;
  /** The chosen space, when it is not the current one. */
  spaceId?: string;
  /** Set to "dedicated" for Own computer or "team" for shared computer. */
  computerMode?: ComputerMode;
  /** Requested storage allowance in GiB when creating a computer (1-15 GiB). */
  diskLimitGb?: number;
  /** Optional model override; omitted when following the Space default. */
  modelProvider?: string;
  modelId?: string;
  modelCredentialId?: string | null;
  /** Optional effort/thinking level override. */
  thinkingLevel?: ThinkingLevel;
  /** Optional isolation preset when creating the bot. */
  contextMode?: BotContextPreset;
  /** Set when the bot should start on its own computer behind this VPN. */
  vpn?: {
    profile: string;
    locked: boolean;
    fallbackProfiles?: string[];
    autoFallback?: boolean;
  };
}

interface BotDraftRow {
  look: NewBotLook;
  name: string;
  nameEdited: boolean;
  created: boolean;
}

interface ModelOverride {
  modelProvider?: string;
  modelId?: string;
  modelCredentialId?: string | null;
  thinkingLevel?: ThinkingLevel;
}

function pickDistinctColor(used: ReadonlySet<string>): string {
  const candidates = BOT_COLORS.filter((color) => !used.has(color.toLowerCase()));
  const pool = candidates.length > 0 ? candidates : BOT_COLORS;
  return pool[Math.floor(Math.random() * pool.length)]!;
}

function nextPaletteColor(current: string): string {
  const index = BOT_COLORS.findIndex((color) => color.toLowerCase() === current.toLowerCase());
  return BOT_COLORS[(index + 1) % BOT_COLORS.length]!;
}

function autoBotName(base: string, index: number): string {
  const trimmed = base.trim();
  if (!trimmed) return "";
  const suffix = ` ${index + 1}`;
  const head = trimmed.slice(0, Math.max(0, BOT_NAME_MAX_LENGTH - suffix.length)).trimEnd();
  return head ? `${head}${suffix}` : `${index + 1}`;
}

function makeInitialRows(existingBots: readonly ExistingBotLook[]): BotDraftRow[] {
  const rows: BotDraftRow[] = [];
  const usedColors = new Set<string>();
  for (let i = 0; i < CREATE_BOT_MAX_QUANTITY; i += 1) {
    const base = i === 0 ? newBotLook(existingBots) : newBotLook();
    const color = i === 0 ? base.color : pickDistinctColor(usedColors);
    usedColors.add(color.toLowerCase());
    rows.push({
      look: { ...base, color },
      name: "",
      nameEdited: false,
      created: false,
    });
  }
  return rows;
}

/** Mounted only while open; the parent unmounts it from `onCancel` or after `onCreate`. */
export function CreateBotDialog({
  avatarSet: accountSet,
  bots = [],
  spaces = [],
  currentSpaceId = null,
  vpn,
  onCancel,
  onCreate,
}: {
  /** The account's set: the new bot takes it unless another is picked here. */
  avatarSet: BotAvatarSet;
  bots?: readonly ExistingBotLook[];
  spaces?: readonly Space[];
  currentSpaceId?: string | null;
  vpn?: ComputerVpnController;
  onCancel: () => void;
  onCreate: (
    inputs: CreateBotDialogInput[],
    client: RpcClient,
    onItemCreated?: (index: number) => void,
  ) => Promise<void>;
}) {
  const { t } = useLingui();
  const hasQueryClient = useContext(QueryClientContext) !== null;
  const spaceSelectId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [baseName, setBaseName] = useState("");
  const [spaceId, setSpaceId] = useState(() => chooseSpaceId(null, spaces, currentSpaceId));
  useEffect(() => {
    if (spaces.length === 0) return;
    setSpaceId((current) => chooseSpaceId(current, spaces, currentSpaceId));
  }, [spaces, currentSpaceId]);
  const targetBots = existingBotsForSpace(
    spaceId,
    spaces,
    !spaceId || spaceId === currentSpaceId ? bots : undefined,
  );
  const [quantity, setQuantity] = useState<(typeof QUANTITIES)[number]>(1);
  const [rows, setRows] = useState<BotDraftRow[]>(() => makeInitialRows(targetBots));
  const userPickedLook = useRef(false);
  const lookSpace = useRef(spaceId);
  const hadBots = useRef(targetBots.length > 0);
  useEffect(() => {
    if (userPickedLook.current) return;
    const spaceChanged = spaceId !== lookSpace.current;
    const botsArrived = !hadBots.current && targetBots.length > 0;
    if (!spaceChanged && !botsArrived) return;
    lookSpace.current = spaceId;
    hadBots.current = targetBots.length > 0;
    setRows((current) => {
      const first = current[0];
      if (!first || first.created) return current;
      const reseeded = reseedBotLook(first.look, targetBots);
      const used = new Set<string>([reseeded.color.toLowerCase()]);
      return current.map((row, index) => {
        if (index === 0) return { ...row, look: reseeded };
        const currentColor = row.look.color.toLowerCase();
        if (!row.created && used.has(currentColor)) {
          const replacement = pickDistinctColor(used);
          used.add(replacement.toLowerCase());
          return { ...row, look: { ...row.look, color: replacement } };
        }
        used.add(currentColor);
        return row;
      });
    });
  }, [spaceId, targetBots]);
  const [pickedSet, setPickedSet] = useState<BotAvatarSet>();
  const avatarSet = pickedSet ?? accountSet;
  const [lookOpen, setLookOpen] = useState(false);
  const [ownComputer, setOwnComputer] = useState(false);
  const [contextMode, setContextMode] = useState<BotContextPreset>("connected");
  const [diskLimitGb, setDiskLimitGb] = useState(COMPUTER_DISK_DEFAULT_GB);
  const [vpnAutoOwnComputer, setVpnAutoOwnComputer] = useState(false);
  const [vpnChoice, setVpnChoice] = useState<NewBotVpnChoice>({ profile: null, locked: false });
  const [modelOverride, setModelOverride] = useState<ModelOverride>({});

  const save = useSave({
    save: async (
      payload: { items: CreateBotDialogInput[]; rowIndices: number[] },
      client: RpcClient,
    ) => {
      await onCreate(payload.items, client, (offset) => {
        const createdIndex = payload.rowIndices[offset];
        if (createdIndex === undefined) return;
        setRows((current) =>
          current.map((row, idx) => (idx === createdIndex ? { ...row, created: true } : row)),
        );
      });
    },
    closesScreen: true,
  });
  const submitting = save.pending;
  const error = save.error ? errorText(save.error, t`Could not create bot`) : null;
  const { botsLocked } = useMemberLimits(spaceId);
  const activeRows = rows.slice(0, quantity);
  const pendingRows = activeRows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => !row.created);

  const [storageOverview, setStorageOverview] = useState<ComputerStorageOverview | null>(null);
  const effectiveOwnComputer = ownComputer || Boolean(vpnChoice.profile);
  const teamAlreadyExists =
    !effectiveOwnComputer && storageOverview?.teamComputerLimitBytes != null;
  const newComputerCount = effectiveOwnComputer ? pendingRows.length : teamAlreadyExists ? 0 : 1;
  const requestedNewBytes = newComputerCount * diskLimitGb * COMPUTER_DISK_BYTES_PER_GIB;
  const driveFreeBytes = storageOverview?.driveFreeBytes ?? null;
  const exceedsDrive =
    newComputerCount > 0 && driveFreeBytes !== null && requestedNewBytes > driveFreeBytes;
  const overcommitted =
    !exceedsDrive &&
    newComputerCount > 0 &&
    driveFreeBytes !== null &&
    storageOverview !== null &&
    storageOverview.allocatedBytes + requestedNewBytes >
      driveFreeBytes + storageOverview.botsUsedBytes;

  const canSubmit =
    !submitting &&
    !botsLocked &&
    !exceedsDrive &&
    pendingRows.length > 0 &&
    (quantity === 1
      ? baseName.trim().length > 0
      : pendingRows.every(({ row }) => row.name.trim().length > 0));

  function handleBaseNameChange(nextBase: string) {
    setBaseName(nextBase);
    setRows((current) =>
      current.map((row, index) =>
        row.created || row.nameEdited ? row : { ...row, name: autoBotName(nextBase, index) },
      ),
    );
  }

  function handleQuantityChange(nextQuantity: (typeof QUANTITIES)[number]) {
    if (nextQuantity === quantity || submitting) return;
    setQuantity(nextQuantity);
    if (nextQuantity > 1) {
      setRows((current) =>
        current.map((row, index) =>
          row.created || row.nameEdited ? row : { ...row, name: autoBotName(baseName, index) },
        ),
      );
    }
  }

  function handlePrimaryColorChange(color: string) {
    userPickedLook.current = true;
    setRows((current) => {
      const next = current.map((row, index) =>
        index === 0 && !row.created ? { ...row, look: { ...row.look, color } } : row,
      );
      // Keep bots 2..4 distinct from Bot 1's newly picked color.
      const used = new Set<string>([color.toLowerCase()]);
      return next.map((row, index) => {
        if (index === 0) return row;
        const currentColor = row.look.color.toLowerCase();
        if (!row.created && used.has(currentColor)) {
          const replacement = pickDistinctColor(used);
          used.add(replacement.toLowerCase());
          return { ...row, look: { ...row.look, color: replacement } };
        }
        used.add(currentColor);
        return row;
      });
    });
  }

  function handleRowColorCycle(index: number) {
    if (index === 0) userPickedLook.current = true;
    setRows((current) =>
      current.map((row, idx) =>
        idx === index && !row.created
          ? { ...row, look: { ...row.look, color: nextPaletteColor(row.look.color) } }
          : row,
      ),
    );
  }

  function handleVpnChange(next: NewBotVpnChoice) {
    setVpnChoice(next);
    if (next.profile) {
      if (!ownComputer) {
        setOwnComputer(true);
        setVpnAutoOwnComputer(true);
      }
    } else {
      setVpnAutoOwnComputer(false);
    }
  }

  function handleOwnComputerChange(checked: boolean) {
    setOwnComputer(checked);
    setVpnAutoOwnComputer(false);
    if (!checked && vpnChoice.profile) {
      setVpnChoice({ profile: null, locked: false, fallbackProfiles: [], autoFallback: false });
    }
  }

  function create() {
    if (!canSubmit) return;
    primeBotCreateAudio();
    const computerMode: ComputerMode = ownComputer || vpnChoice.profile ? "dedicated" : "team";
    const items: CreateBotDialogInput[] = pendingRows.map(({ row, index }) => {
      const rowName = quantity === 1 && index === 0 ? baseName.trim() : row.name.trim();
      return {
        name: rowName,
        ...newBotLookInput(avatarSet, row.look),
        ...(avatarSet === accountSet ? {} : { chosenAvatarSet: avatarSet }),
        ...(spaceId && spaceId !== currentSpaceId ? { spaceId } : {}),
        computerMode,
        ...(contextMode !== "connected" ? { contextMode } : {}),
        ...(newComputerCount > 0 ? { diskLimitGb } : {}),
        ...(modelOverride.modelProvider && modelOverride.modelId
          ? {
              modelProvider: modelOverride.modelProvider,
              modelId: modelOverride.modelId,
              modelCredentialId: modelOverride.modelCredentialId ?? null,
            }
          : {}),
        ...(modelOverride.thinkingLevel ? { thinkingLevel: modelOverride.thinkingLevel } : {}),
        ...(vpnChoice.profile
          ? {
              vpn: {
                profile: vpnChoice.profile,
                locked: vpnChoice.locked,
                ...(vpnChoice.fallbackProfiles?.length
                  ? { fallbackProfiles: vpnChoice.fallbackProfiles }
                  : {}),
                ...(vpnChoice.autoFallback ? { autoFallback: true } : {}),
              },
            }
          : {}),
      };
    });
    save.run({
      items,
      rowIndices: pendingRows.map(({ index }) => index),
    });
  }

  const primaryRow = rows[0]!;
  const primaryIdentity = newBotPreviewIdentity(avatarSet, primaryRow.look);
  const styleOptions = useMemo(
    () =>
      BOT_AVATAR_SET_LIST.map((set) => ({
        value: set.id,
        label: set.name,
        icon: (
          <span className="inline-flex size-4.5 shrink-0 items-center justify-center overflow-hidden [&_svg]:size-full">
            <BotAvatar
              color={
                isIllustratedSet(set.id) && !parseWardrobe(primaryRow.look.color)
                  ? wardrobeValue(primaryRow.look.color, {
                      prop: "mail",
                      hat: "none",
                      outfit: "pilot",
                    })
                  : primaryRow.look.color
              }
              avatarSet={set.id}
              identity={newBotPreviewIdentity(set.id, primaryRow.look)}
              activity="idle"
              size={18}
            />
          </span>
        ),
      })),
    [primaryRow.look],
  );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onCancel();
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        initialFocus={nameRef}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto pointer-fine:max-h-[calc(100%-5rem)] sm:max-w-md"
        data-testid="create-bot-dialog"
      >
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            create();
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-center">
              <Trans>New bot</Trans>
            </DialogTitle>
          </DialogHeader>
          {spaces.length > 1 ? (
            <Field orientation="horizontal">
              <FieldLabel htmlFor={spaceSelectId} className="shrink-0">
                <Trans>Space</Trans>
              </FieldLabel>
              <OptionSelect
                id={spaceSelectId}
                disabled={submitting}
                value={spaceId}
                onValueChange={setSpaceId}
                options={spaces.map((space) => ({ value: space.id, label: space.name }))}
                data-testid="create-bot-space"
              />
            </Field>
          ) : null}

          <div className="flex min-w-0 items-center gap-2">
            <AvatarDownloadMenu name={baseName}>
              <button
                type="button"
                disabled={submitting}
                aria-expanded={lookOpen}
                aria-label={t`Customize avatar style and color`}
                title={t`Customize style & color`}
                data-testid="create-bot-look-toggle"
                onClick={() => setLookOpen((open) => !open)}
                className={cn(
                  "relative flex size-10 shrink-0 items-center justify-center rounded-xl border bg-muted/40 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                  lookOpen ? "border-ring bg-muted" : "border-input",
                )}
              >
                <BotAvatar
                  color={primaryRow.look.color}
                  identity={primaryIdentity}
                  size={28}
                  avatarSet={avatarSet}
                />
                <span
                  aria-hidden="true"
                  className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full border border-background bg-primary text-primary-foreground"
                >
                  <Pencil className="size-2.5" />
                </span>
              </button>
            </AvatarDownloadMenu>

            <Input
              ref={nameRef}
              aria-label={t`Name`}
              placeholder={t`Name your bot`}
              value={baseName}
              maxLength={BOT_NAME_MAX_LENGTH}
              disabled={submitting}
              onChange={(event) => handleBaseNameChange(event.target.value)}
              className="min-w-0 flex-1"
            />

            <fieldset
              aria-label={t`Quantity`}
              data-testid="create-bot-quantity"
              className="m-0 inline-flex shrink-0 rounded-lg border border-input bg-muted/40 p-0.5"
            >
              {QUANTITIES.map((count) => {
                const selected = quantity === count;
                return (
                  <button
                    key={count}
                    type="button"
                    disabled={submitting}
                    aria-pressed={selected}
                    data-testid={`create-bot-quantity-${count}`}
                    onClick={() => handleQuantityChange(count)}
                    className={cn(
                      "min-w-7 rounded-md px-2 py-1 text-body-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                      selected
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {count}
                  </button>
                );
              })}
            </fieldset>
          </div>

          {lookOpen ? (
            <div
              data-testid="create-bot-look-popover"
              className="min-w-0 space-y-2.5 rounded-xl border border-border/70 bg-muted/30 p-3"
            >
              <Field orientation="horizontal">
                <FieldLabel htmlFor="create-bot-style-select" className="shrink-0">
                  <Trans>Style</Trans>
                </FieldLabel>
                <OptionSelect
                  id="create-bot-style-select"
                  data-testid="create-bot-style-select"
                  aria-label={t`Style`}
                  value={avatarSet}
                  options={styleOptions}
                  showSelectedIcon
                  disabled={submitting}
                  onValueChange={(next) => setPickedSet(next)}
                />
              </Field>
              <div className="space-y-1.5">
                <span className="text-caption font-medium text-muted-foreground">
                  {quantity > 1 ? <Trans>Primary color</Trans> : <Trans>Color</Trans>}
                </span>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  {BOT_COLORS.map((color) => {
                    const selected = primaryRow.look.color.toLowerCase() === color.toLowerCase();
                    return (
                      <button
                        key={color}
                        type="button"
                        disabled={submitting}
                        onClick={() => handlePrimaryColorChange(color)}
                        aria-label={t`Color ${color}`}
                        aria-pressed={selected}
                        className={cn(
                          "size-5.5 rounded-full border transition-[transform,opacity] hover:opacity-80 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                          selected
                            ? "scale-105 border-transparent ring-2 ring-foreground ring-offset-2 ring-offset-popover"
                            : "border-border",
                        )}
                        style={{ backgroundColor: color }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}

          {quantity > 1 ? (
            <div className="space-y-2" data-testid="create-bot-names-list">
              {activeRows.map((row, index) => (
                <div key={row.look.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={row.created || submitting}
                    onClick={() => handleRowColorCycle(index)}
                    aria-label={t`Change color for bot ${index + 1}`}
                    title={t`Click to cycle color`}
                    className="relative flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                  >
                    <BotAvatar
                      color={row.look.color}
                      identity={newBotPreviewIdentity(avatarSet, row.look)}
                      size={22}
                      avatarSet={avatarSet}
                    />
                  </button>
                  <Input
                    aria-label={t`Bot ${index + 1} name`}
                    data-testid={`create-bot-name-${index}`}
                    placeholder={t`Bot ${index + 1}`}
                    value={row.name}
                    maxLength={BOT_NAME_MAX_LENGTH}
                    disabled={row.created || submitting}
                    onChange={(event) => {
                      const value = event.target.value;
                      setRows((current) =>
                        current.map((entry, idx) =>
                          idx === index ? { ...entry, name: value, nameEdited: true } : entry,
                        ),
                      );
                    }}
                  />
                  {row.created ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-emerald-500">
                      <Check className="size-3.5" aria-hidden="true" />
                      <Trans>Created</Trans>
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {error ? (
            <p
              role="alert"
              data-testid="create-bot-error"
              className="text-body-sm text-destructive"
            >
              {error}
            </p>
          ) : null}

          <div className="min-w-0 space-y-2.5">
            {hasQueryClient ? (
              <CreateBotStorageOverviewSync
                spaceId={spaceId ?? currentSpaceId}
                onLoaded={setStorageOverview}
              />
            ) : null}
            {hasQueryClient ? (
              <CreateBotModelFields disabled={submitting} onChange={setModelOverride} />
            ) : null}

            <div className="space-y-2.5 rounded-xl border border-border/60 p-3">
              <div className="space-y-1">
                <label
                  htmlFor="create-bot-own-computer"
                  className="flex min-h-7 cursor-pointer items-center justify-between gap-3 text-body text-foreground"
                >
                  <span>
                    <Trans>Own computer</Trans>
                  </span>
                  <Switch
                    id="create-bot-own-computer"
                    data-testid="create-bot-own-computer"
                    checked={ownComputer}
                    disabled={submitting}
                    onCheckedChange={handleOwnComputerChange}
                  />
                </label>
                {vpnAutoOwnComputer ? (
                  <p className="text-caption text-muted-foreground">
                    <Trans>Turned on automatically so each bot gets its own VPN.</Trans>
                  </p>
                ) : null}
              </div>

              <div className="space-y-2 border-t border-border/60 pt-2.5">
                <div className="flex items-center justify-between gap-2 text-body-sm">
                  <span className="font-medium text-foreground">
                    {teamAlreadyExists ? (
                      <Trans>Shared team storage</Trans>
                    ) : newComputerCount > 1 ? (
                      <Trans>Space per bot</Trans>
                    ) : (
                      <Trans>Computer space</Trans>
                    )}
                  </span>
                  <span className="font-medium tabular-nums text-foreground">
                    {teamAlreadyExists && storageOverview?.teamComputerLimitBytes != null ? (
                      storageOverview.teamComputerUsedBytes !== null ? (
                        <Trans>
                          {formatStorageBytes(storageOverview.teamComputerUsedBytes)} /{" "}
                          {formatStorageBytes(storageOverview.teamComputerLimitBytes)}
                        </Trans>
                      ) : (
                        formatStorageBytes(storageOverview.teamComputerLimitBytes)
                      )
                    ) : newComputerCount > 1 ? (
                      <Trans>
                        {diskLimitGb} GB each ({newComputerCount * diskLimitGb} GB total)
                      </Trans>
                    ) : (
                      `${diskLimitGb} GB`
                    )}
                  </span>
                </div>

                {!teamAlreadyExists ? (
                  <div className="space-y-1">
                    <Slider
                      aria-label={t`Computer space`}
                      data-testid="create-bot-storage-slider"
                      min={storageOverview?.minGb ?? COMPUTER_DISK_MIN_GB}
                      max={storageOverview?.maxGb ?? COMPUTER_DISK_MAX_GB}
                      step={1}
                      value={diskLimitGb}
                      disabled={submitting}
                      onValueChange={(next) => {
                        const value = Array.isArray(next) ? next[0] : next;
                        if (typeof value === "number") setDiskLimitGb(value);
                      }}
                    />
                    <div className="flex justify-between text-caption text-muted-foreground tabular-nums">
                      <span>{storageOverview?.minGb ?? COMPUTER_DISK_MIN_GB} GB</span>
                      <span>
                        <Trans>{COMPUTER_DISK_DEFAULT_GB} GB default</Trans>
                      </span>
                      <span>{storageOverview?.maxGb ?? COMPUTER_DISK_MAX_GB} GB</span>
                    </div>
                  </div>
                ) : null}

                <StorageBar
                  driveTotalBytes={storageOverview?.driveTotalBytes ?? null}
                  driveFreeBytes={driveFreeBytes}
                  driveUsedBytes={storageOverview?.driveUsedBytes ?? null}
                  otherBotsBytes={
                    teamAlreadyExists
                      ? Math.max(
                          0,
                          (storageOverview?.botsUsedBytes ?? 0) -
                            (storageOverview?.teamComputerUsedBytes ?? 0),
                        )
                      : (storageOverview?.botsUsedBytes ?? 0)
                  }
                  selectedBytes={
                    teamAlreadyExists
                      ? (storageOverview?.teamComputerUsedBytes ?? 0)
                      : requestedNewBytes
                  }
                  selectedExistingBytes={
                    teamAlreadyExists ? (storageOverview?.teamComputerUsedBytes ?? 0) : 0
                  }
                  selectedLabel={
                    teamAlreadyExists
                      ? t`Team computer`
                      : newComputerCount > 1
                        ? t`These ${newComputerCount} bots`
                        : t`This new bot`
                  }
                  selectedColor={primaryRow.look.color}
                  overBudget={exceedsDrive}
                />

                {exceedsDrive && driveFreeBytes !== null ? (
                  <Notice tone="error">
                    <Trans>
                      Not enough free drive space. Only {formatStorageBytes(driveFreeBytes)} is
                      free, so {formatStorageBytes(requestedNewBytes)} cannot fit. Lower space or
                      create fewer bots.
                    </Trans>
                  </Notice>
                ) : overcommitted && driveFreeBytes !== null && storageOverview ? (
                  <Notice tone="warning">
                    <Trans>
                      Promised bot space (
                      {formatStorageBytes(storageOverview.allocatedBytes + requestedNewBytes)}) is
                      more than the {formatStorageBytes(driveFreeBytes)} free on your drive.
                    </Trans>
                  </Notice>
                ) : null}
              </div>

              <div className="border-t border-border/60 pt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-body-sm font-medium text-foreground">Isolation mode</span>
                  <fieldset
                    aria-label="Isolation mode"
                    className="grid grid-cols-3 gap-0.5 rounded-lg border border-border bg-background p-0.5"
                  >
                    {(
                      [
                        { value: "connected", label: "Connected" },
                        { value: "isolated", label: "Isolated" },
                        { value: "chat_only", label: "Chat-Only" },
                      ] as const
                    ).map((preset) => (
                      <button
                        key={preset.value}
                        type="button"
                        aria-pressed={contextMode === preset.value}
                        disabled={submitting}
                        onClick={() => setContextMode(preset.value)}
                        className={`rounded-md px-2 py-1 text-caption font-medium transition-colors ${
                          contextMode === preset.value
                            ? "bg-card text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </fieldset>
                </div>
              </div>

              {vpn ? (
                <div className="border-t border-border/60 pt-2.5">
                  <CreateBotVpnField vpn={vpn} value={vpnChoice} onChange={handleVpnChange} />
                </div>
              ) : null}
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={submitting} onClick={onCancel}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {quantity > 1 && pendingRows.length > 1 ? (
                <Trans>Create {pendingRows.length}</Trans>
              ) : (
                <Trans>Create</Trans>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CreateBotModelFields({
  disabled,
  onChange,
}: {
  disabled: boolean;
  onChange: (override: ModelOverride) => void;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const credentialsQuery = useQuery(queries.models.credentials.queryOptions());
  const catalogQuery = useQuery(queries.models.list.queryOptions());
  const meQuery = useQuery(queries.me.queryOptions());
  const [modelKey, setModelKey] = useState("");
  const [thinkingLevel, setThinkingLevel] = useState("");

  const credentials = credentialsQuery.data ?? [];
  const rawCatalog = catalogQuery.data ?? [];
  const catalog = useMemo(() => rawCatalog.map(localizeModelEntry), [rawCatalog]);
  const me = meQuery.data ?? null;

  const {
    shownKey,
    choices,
    thinkingLevels,
    defaultThinkingLevel,
    savedModelKey,
    savedThinkingLevel,
  } = botModelState({ credentials, catalog, me, modelKey });

  if (choices.length === 0) return null;

  function emit(nextModelKey: string, nextThinking: string) {
    const nextState = botModelState({ credentials, catalog, me, modelKey: nextModelKey });
    const picked = nextModelKey ? nextState.selectedModel : null;
    onChange({
      ...(picked
        ? {
            modelProvider: picked.provider,
            modelId: picked.modelId,
            modelCredentialId: picked.credentialId,
          }
        : {}),
      ...(nextThinking ? { thinkingLevel: nextThinking as ThinkingLevel } : {}),
    });
  }

  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="min-w-0 flex-1 rounded-lg border border-input px-3">
        <ChatModelPicker
          id="create-bot-model"
          choices={choices}
          value={shownKey}
          disabled={disabled}
          onChange={(key) => {
            const nextKey = savedModelKey(key);
            setModelKey(nextKey);
            setThinkingLevel("");
            emit(nextKey, "");
          }}
        />
      </div>
      {thinkingLevels.length > 0 ? (
        <div className="flex h-12 shrink-0 items-center gap-1.5 rounded-lg border border-input px-2.5">
          <span className="text-body-sm text-muted-foreground">
            <Trans>Effort</Trans>
          </span>
          <OptionSelect
            id="create-bot-effort"
            data-testid="create-bot-effort-select"
            aria-label={t`Effort`}
            disabled={disabled}
            value={(thinkingLevel || defaultThinkingLevel) as ThinkingLevel}
            options={thinkingLevels.map((level) => ({
              value: level,
              label: thinkingLevelLabel(level),
            }))}
            className="h-8 w-auto min-w-16 border-0 bg-transparent px-1 dark:bg-transparent"
            onValueChange={(level) => {
              const nextThinking = savedThinkingLevel(level as ThinkingLevel) ?? "";
              setThinkingLevel(nextThinking);
              emit(modelKey, nextThinking);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

function CreateBotStorageOverviewSync({
  spaceId,
  onLoaded,
}: {
  spaceId: string | null;
  onLoaded: (overview: ComputerStorageOverview | null) => void;
}) {
  const query = useQuery<ComputerStorageOverview | null>({
    queryKey: ["computer", "storageOverview", spaceId ?? "current"],
    queryFn: async () => {
      const targetRpc = spaceId ? rpcForSpace(spaceId) : rpc;
      return (await targetRpc.computer?.storageOverview?.()) ?? null;
    },
    staleTime: 10_000,
  });

  useEffect(() => {
    onLoaded(query.data ?? null);
  }, [query.data, onLoaded]);

  return null;
}
