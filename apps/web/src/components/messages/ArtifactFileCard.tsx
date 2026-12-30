import { i18n } from "@lingui/core";
import { ph, t as translate } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@rakazo/chat-ui/web";
import {
  ATTACHMENT_IN_MEMORY_MAX_BYTES,
  ATTACHMENT_MAX_BYTES,
  artifactPreviewKind,
  isAttachmentAudioMimeType,
} from "@rakazo/contracts";
import { fileSizeParts } from "@rakazo/core";
import { bestEffort } from "@rakazo/logging/best-effort";
import {
  Button,
  CopyTextFallback,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  Spinner,
} from "@rakazo/ui-web";
import {
  Check,
  Code2,
  Copy,
  Download,
  FileText,
  Maximize,
  Play,
  Share2,
  X,
} from "lucide-react";
import type { RefObject } from "react";
import { Suspense, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { useCopyText } from "../../lib/copy-text";
import type { ArtifactTarget } from "../../lib/pages/artifact-open";
import {
  canShareArtifacts,
  downloadArtifact,
  downloadArtifactBytes,
  downloadArtifactLink,
  downloadArtifactUrl,
  fetchArtifactBytes,
  shareArtifact,
  shareArtifactBytes,
} from "../../lib/pages/artifact-open";
import { AttachmentPlaybackPausedContext } from "../../lib/pages/attachment-playback-context";
import { selectFilePreviewContents } from "../../lib/pages/file-preview-selection";
import { lazyComponent } from "../../lib/platform/preload-recovery";
import { errorText } from "../../lib/query/user-error";
import { useNearViewport } from "../../lib/use-near-viewport";
import { BuiCard } from "../ai/primitives";
import { IconTooltip } from "../IconTooltip";
import { Notice } from "../Notice";
import { VoiceNotePlayer } from "../VoiceNotePlayer";

const PdfViewer = lazyComponent(() => import("./PdfViewer").then((module) => module.PdfViewer));

const SandboxedHtmlViewer = lazyComponent(() =>
  import("./SandboxedHtmlViewer").then((module) => module.SandboxedHtmlViewer),
);

const TextArtifactPreview = lazyComponent(() =>
  import("./TextArtifactPreview").then((module) => module.TextArtifactPreview),
);

type ArtifactFileCardProps = {
  target: ArtifactTarget;
  artifactId: string;
  name: string;
  mimeType: string;
  size: number;
  /** Sent by the user rather than a bot (colours the voice note bubble). */
  fromUser?: boolean;
};

function isTextPreview(mimeType: string) {
  const kind = artifactPreviewKind(mimeType);
  return kind === "markdown" || kind === "html" || kind === "text";
}

function isPreviewable(mimeType: string) {
  return isTextPreview(mimeType) || artifactPreviewKind(mimeType) === "pdf";
}

export function ArtifactFileCard(props: ArtifactFileCardProps) {
  const { t } = useLingui();
  // Too large to load into the page: it only downloads.
  const tooLargeToOpen = props.size > ATTACHMENT_IN_MEMORY_MAX_BYTES;
  const previewable = isPreviewable(props.mimeType) && !tooLargeToOpen;
  const previewButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  async function startDownload(src?: string) {
    setDownloadError(null);
    try {
      // Past the small limit the browser streams the file itself; fetching it as bytes would hold
      // it in the server's memory and the page's several times over. The Android app's saver
      // takes bytes, so it keeps that path.
      const streamed =
        tooLargeToOpen || (props.size > ATTACHMENT_MAX_BYTES && !("BondBotNative" in window));
      if (src) downloadArtifactUrl(props.name, src);
      else if (streamed) downloadArtifactLink(props.artifactId);
      else await downloadArtifact(props.target, props.artifactId, props.name, props.mimeType);
    } catch {
      setDownloadError(t`Could not download ${props.name}. Try again.`);
    }
  }

  async function startShare() {
    setDownloadError(null);
    try {
      await shareArtifact(props.target, props.artifactId, props.name, props.mimeType);
    } catch {
      setDownloadError(`Could not share ${props.name}. Open the file and try Share there.`);
    }
  }

  if (isAttachmentAudioMimeType(props.mimeType) && !tooLargeToOpen) {
    return (
      <div>
        <VoiceNotePlayer
          key={JSON.stringify([props.target, props.artifactId, props.mimeType])}
          target={props.target}
          artifactId={props.artifactId}
          name={props.name}
          mimeType={props.mimeType}
          size={props.size}
          fromUser={props.fromUser}
          onDownload={startDownload}
        />
        {downloadError ? <DownloadError message={downloadError} /> : null}
      </div>
    );
  }

  if (artifactPreviewKind(props.mimeType) === "video" && !tooLargeToOpen) {
    return (
      <div className="w-md max-w-full">
        <VideoArtifactPreview
          key={JSON.stringify([props.target, props.artifactId, props.mimeType])}
          {...props}
          onDownload={startDownload}
        />
        {downloadError ? <DownloadError message={downloadError} /> : null}
      </div>
    );
  }

  if (!previewable) {
    return (
      <div>
        <BuiCard data-chat-block="files" className="overflow-hidden">
          <button
            type="button"
            data-message-attachment
            onClick={() => void startDownload()}
            className="w-full px-4 py-3 text-start text-body text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60"
          >
            <div className="font-medium">{props.name}</div>
            <div className="mt-1 flex gap-2 text-muted-foreground">
              <span>{props.mimeType}</span>
              <span>{formatSize(props.size)}</span>
            </div>
          </button>
        </BuiCard>
        {downloadError ? <DownloadError message={downloadError} /> : null}
      </div>
    );
  }

  return (
    <>
      <div>
        <BuiCard
          data-chat-block="files"
          className="flex min-w-[280px] overflow-hidden text-start text-foreground"
        >
          <button
            data-message-attachment
            ref={previewButton}
            type="button"
            aria-label={t`Preview ${props.name}`}
            onClick={() => setPreviewOpen(true)}
            className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-start hover:bg-accent"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-muted text-foreground">
              {props.mimeType === "text/html" ? (
                <Code2 size={21} strokeWidth={1.8} />
              ) : (
                <FileText size={21} strokeWidth={1.8} />
              )}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-body font-medium">{props.name}</span>
              <span className="mt-0.5 block text-body-sm text-muted-foreground">
                {formatSize(props.size)}
              </span>
            </span>
          </button>
          <IconTooltip label={t`Download ${props.name}`}>
            <button
              type="button"
              aria-label={t`Download ${props.name}`}
              onClick={() => void startDownload()}
              className="grid w-14 shrink-0 place-items-center border-s border-border text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <Download size={19} strokeWidth={1.8} />
            </button>
          </IconTooltip>
          {canShareArtifacts() ? (
            <IconTooltip label={`Share ${props.name}`}>
              <button
                type="button"
                aria-label={`Share ${props.name}`}
                onClick={() => void startShare()}
                className="grid w-14 shrink-0 place-items-center border-s border-border text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <Share2 size={19} strokeWidth={1.8} />
              </button>
            </IconTooltip>
          ) : null}
        </BuiCard>
        {downloadError ? <DownloadError message={downloadError} /> : null}
      </div>
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent
          onKeyDown={(event) =>
            selectFilePreviewContents(
              event,
              event.currentTarget.querySelector("[data-file-preview-body]"),
            )
          }
          showCloseButton={false}
          initialFocus={closeButton}
          finalFocus={previewButton}
          className="flex h-[min(88dvh,900px)] w-[min(960px,94vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
        >
          <FilePreview
            {...props}
            closeButtonRef={closeButton}
            onClose={() => setPreviewOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

function FilePreview({
  target,
  artifactId,
  name,
  mimeType,
  closeButtonRef,
  onClose,
}: ArtifactFileCardProps & {
  closeButtonRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "ready"; bytes: Uint8Array; text?: string }
    | { status: "error"; message: string }
  >({ status: "loading" });
  const [copied, copy, copyFailed, resetCopy, copyFailedText] = useCopyText();
  const targetBotId = "botId" in target ? target.botId : undefined;
  const targetGroupId = "groupId" in target ? target.groupId : undefined;

  useEffect(() => {
    let cancelled = false;
    const artifactTarget: ArtifactTarget =
      targetBotId !== undefined ? { botId: targetBotId } : { groupId: targetGroupId! };
    void fetchArtifactBytes(artifactTarget, artifactId)
      .then((bytes) => {
        if (cancelled) return;
        if (!isTextPreview(mimeType)) {
          setState({ status: "ready", bytes });
          return;
        }
        try {
          const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
          setState({ status: "ready", bytes, text });
        } catch {
          setState({ status: "error", message: t`This file is not valid UTF-8 text.` });
        }
      })
      .catch((error) => {
        if (cancelled) return;
        setState({
          status: "error",
          message: errorText(error, t`Could not load this file.`),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [artifactId, targetBotId, targetGroupId, mimeType, t]);
  const kind = artifactPreviewKind(mimeType);
  const loadingPreview = (
    <div className="absolute inset-0 grid place-items-center text-muted-foreground">
      <Spinner aria-label={t`Loading preview…`} />
    </div>
  );

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-border px-5">
        <DialogTitle className="min-w-0 flex-1 truncate text-body font-medium text-foreground">
          {name}
        </DialogTitle>
        {state.status === "ready" &&
        state.text !== undefined &&
        (kind === "markdown" || kind === "text") ? (
          <IconTooltip label={copied ? t`Copied` : t`Copy ${name}`}>
            <Button
              variant="ghost"
              size="icon-lg"
              className="rounded-full text-muted-foreground"
              aria-label={copied ? t`Copied` : t`Copy ${name}`}
              onClick={() => void copy(state.text!)}
            >
              {copied ? <Check /> : <Copy />}
            </Button>
          </IconTooltip>
        ) : null}
        <CopyTextFallback
          open={copyFailed}
          onOpenChange={resetCopy}
          text={copyFailedText}
          label={t`Copy ${name}`}
        />
        <IconTooltip label={t`Download ${name}`}>
          <Button
            variant="ghost"
            size="icon-lg"
            className="rounded-full text-muted-foreground"
            aria-label={t`Download ${name}`}
            onClick={() =>
              void (async () => {
                setDownloadError(null);
                try {
                  if (state.status === "ready") downloadArtifactBytes(name, mimeType, state.bytes);
                  else await downloadArtifact(target, artifactId, name);
                } catch {
                  setDownloadError(t`Could not download ${name}. Try again.`);
                }
              })()
            }
          >
            <Download />
          </Button>
        </IconTooltip>
        {canShareArtifacts() ? (
          <IconTooltip label={`Share ${name}`}>
            <Button
              variant="ghost"
              size="icon-lg"
              className="rounded-full text-muted-foreground"
              aria-label={`Share ${name}`}
              onClick={() =>
                void (async () => {
                  setDownloadError(null);
                  try {
                    if (state.status === "ready")
                      await shareArtifactBytes(name, mimeType, state.bytes);
                    else await shareArtifact(target, artifactId, name, mimeType);
                  } catch {
                    setDownloadError(`Could not share ${name}.`);
                  }
                })()
              }
            >
              <Share2 />
            </Button>
          </IconTooltip>
        ) : null}
        <DialogClose
          ref={closeButtonRef}
          aria-label={t`Close preview`}
          render={
            <Button variant="ghost" size="icon-lg" className="rounded-full text-muted-foreground" />
          }
        >
          <X />
        </DialogClose>
      </header>
      {downloadError ? (
        <div className="shrink-0 px-5 pt-4">
          <DownloadError message={downloadError} />
        </div>
      ) : null}
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        {state.status === "loading" ? (
          loadingPreview
        ) : state.status === "error" ? (
          <Notice tone="error" className="m-5">
            {state.message}
          </Notice>
        ) : kind === "html" && state.text !== undefined ? (
          <Suspense fallback={loadingPreview}>
            <SandboxedHtmlViewer html={state.text} title={name} allowPrint onEscape={onClose} />
          </Suspense>
        ) : kind === "pdf" ? (
          <Suspense fallback={loadingPreview}>
            <PdfViewer bytes={state.bytes} title={name} />
          </Suspense>
        ) : state.text !== undefined && kind === "text" ? (
          <Suspense fallback={loadingPreview}>
            <TextArtifactPreview text={state.text} name={name} />
          </Suspense>
        ) : state.text !== undefined ? (
          <article
            data-file-preview-body
            className="mx-auto w-full max-w-[760px] px-8 py-10 text-body-lg leading-7 text-foreground sm:px-12 sm:py-12"
          >
            <ChatMarkdown>{state.text}</ChatMarkdown>
          </article>
        ) : null}
      </div>
    </>
  );
}

function useArtifactPlayback({ target, artifactId, mimeType }: ArtifactFileCardProps) {
  const [state, setState] = useState<
    { status: "idle" | "loading" | "error" } | { status: "ready"; src: string }
  >({ status: "idle" });
  const lifetime = useRef<{ cancelled: boolean; started: boolean; url?: string }>(null);

  useEffect(() => {
    const current: NonNullable<typeof lifetime.current> = { cancelled: false, started: false };
    lifetime.current = current;
    return () => {
      current.cancelled = true;
      if (current.url) URL.revokeObjectURL(current.url);
    };
  }, []);

  function playbackFailed() {
    const current = lifetime.current;
    if (!current || current.cancelled) return;
    if (current.url) URL.revokeObjectURL(current.url);
    current.url = undefined;
    current.started = false;
    setState({ status: "error" });
  }

  async function loadMedia() {
    const current = lifetime.current;
    if (!current || current.cancelled || current.started) return;
    current.started = true;
    setState({ status: "loading" });
    try {
      const bytes = await fetchArtifactBytes(target, artifactId);
      if (current.cancelled) return;
      current.url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mimeType }));
      setState({ status: "ready", src: current.url });
    } catch {
      if (!current.cancelled) playbackFailed();
    }
  }

  return { state, loadMedia, playbackFailed };
}

type PlayableArtifactProps = ArtifactFileCardProps & {
  onDownload: (src?: string) => Promise<void>;
};

function VideoArtifactPreview({ onDownload, ...props }: PlayableArtifactProps) {
  const { t } = useLingui();
  const { name } = props;
  const { state, loadMedia, playbackFailed } = useArtifactPlayback(props);
  const paused = useContext(AttachmentPlaybackPausedContext);
  const frame = useRef<HTMLDivElement>(null);
  const near = useNearViewport(frame);
  const video = useRef<HTMLVideoElement>(null);
  const startedSrc = useRef<string>(null);
  const [playRequested, setPlayRequested] = useState(false);
  const controls = playRequested && state.status === "ready";
  const preload = useEffectEvent(() => void loadMedia());

  useEffect(() => {
    if (near) preload();
  }, [near]);

  function playLoadedVideo(player: HTMLVideoElement, src: string) {
    startedSrc.current = src;
    void bestEffort("Start attachment video", player.play());
  }

  function play() {
    setPlayRequested(true);
    if (state.status === "ready" && video.current && !paused) {
      playLoadedVideo(video.current, state.src);
    } else {
      void loadMedia();
    }
  }

  function enterFullscreen() {
    const player = video.current;
    play();
    if (!player) return;
    player.controls = true;
    if (typeof player.requestFullscreen === "function") {
      void bestEffort("Enter attachment video fullscreen", player.requestFullscreen());
      return;
    }
    const webkitVideo = player as HTMLVideoElement & { webkitEnterFullscreen?: () => void };
    webkitVideo.webkitEnterFullscreen?.();
  }

  useEffect(() => {
    const player = video.current;
    if (!player || !controls || state.status !== "ready") return;
    if (paused) {
      player.pause();
      return;
    }
    if (startedSrc.current === state.src) return;
    playLoadedVideo(player, state.src);
  }, [controls, paused, state]);

  return (
    <>
      <div
        ref={frame}
        className="group/video relative grid aspect-video place-items-center overflow-hidden rounded-2xl bg-muted"
      >
        {state.status === "ready" ? (
          // biome-ignore lint/a11y/useMediaCaption: Attachment playback has no caption track supplied by the author.
          <video
            ref={video}
            src={state.src}
            controls={controls}
            playsInline
            preload="auto"
            aria-label={name}
            aria-hidden={controls ? undefined : true}
            onError={playbackFailed}
            className="absolute inset-0 h-full w-full object-contain aria-hidden:pointer-events-none"
          />
        ) : null}
        {controls ? null : playRequested && state.status === "loading" ? (
          <Spinner aria-label={t`Loading preview…`} />
        ) : (
          <IconTooltip label={t`Play ${name}`}>
            <Button
              variant="secondary"
              size="icon-lg"
              aria-label={t`Play ${name}`}
              className={
                state.status === "ready" ? "relative bg-background hover:bg-card" : undefined
              }
              onClick={play}
            >
              <Play />
            </Button>
          </IconTooltip>
        )}
        <div className="pointer-events-auto absolute end-2 top-2 flex items-center gap-1.5 opacity-100 transition-opacity [@media(hover:hover)_and_(pointer:fine)]:pointer-events-none [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover/video:pointer-events-auto [@media(hover:hover)_and_(pointer:fine)]:group-hover/video:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:focus-within:pointer-events-auto [@media(hover:hover)_and_(pointer:fine)]:focus-within:opacity-100">
          {!controls && state.status === "ready" ? (
            <IconTooltip label={t`Fullscreen`}>
              <Button
                variant="secondary"
                size="icon"
                className="bg-background hover:bg-card"
                aria-label={t`Fullscreen`}
                onClick={enterFullscreen}
              >
                <Maximize />
              </Button>
            </IconTooltip>
          ) : null}
          <IconTooltip label={t`Download ${name}`}>
            <Button
              variant="secondary"
              size="icon"
              className={state.status === "ready" ? "bg-background hover:bg-card" : undefined}
              aria-label={t`Download ${name}`}
              onClick={() => void onDownload(state.status === "ready" ? state.src : undefined)}
            >
              <Download />
            </Button>
          </IconTooltip>
        </div>
      </div>
      {playRequested && state.status === "error" ? (
        <DownloadError message={t`Could not play that clip.`} />
      ) : null}
    </>
  );
}

function DownloadError({ message }: { message: string }) {
  return (
    <div role="alert" className="mt-2 text-start text-body-sm text-destructive">
      {message}
    </div>
  );
}

function formatSize(bytes: number): string {
  const parts = fileSizeParts(bytes, i18n.locale || "en");
  if (!parts) return "";
  const size = parts.amount;
  switch (parts.unit) {
    case "B":
      return translate`${ph({ size })} B`;
    case "KB":
      return translate`${parts.amount} KB`;
    case "MB":
      return translate`${parts.amount} MB`;
    case "GB":
      return translate`${parts.amount} GB`;
    case "TB":
      return translate`${parts.amount} TB`;
  }
}
