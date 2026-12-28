import { ChevronDownIcon } from "lucide-react";
import { type ComponentProps, useRef } from "react";

import { useEnvironmentModelFavorites } from "../../hooks/useSettings";
import { providerModelKey } from "@t3tools/client-runtime/model-ordering";
import {
  isProviderInstancePickerReady,
  resolveProviderInstanceInitials,
  shouldShowInstanceBadge,
} from "../../providerInstances";
import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ComposerControl } from "./ComposerControl";
import { resolveModelPickerSelectedModel } from "./ModelPickerContent";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { getTriggerDisplayModelName } from "./providerIconUtils";
import { ProviderModelPicker } from "./ProviderModelPicker";

type Props = ComponentProps<typeof ProviderModelPicker>;

function revealActivePick(button: HTMLButtonElement | null) {
  const strip = button?.parentElement;
  if (!button || !strip) return;
  return observeResize(strip, () => {
    if (strip.scrollWidth > strip.clientWidth) {
      button.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  });
}

export function QuickModelPicker(props: Props) {
  const { favorites } = useEnvironmentModelFavorites(props.environmentId);
  const lastWheel = useRef(-Infinity);
  if (!favorites.length || props.selectedModels || props.size === "xs") {
    return <ProviderModelPicker {...props} />;
  }
  const keys = new Set(
    favorites.map((favorite) => providerModelKey(favorite.provider, favorite.model)),
  );
  const picks = props.instanceEntries.flatMap((entry) => {
    if (!isProviderInstancePickerReady(entry)) return [];
    const options = props.modelOptionsByInstance.get(entry.instanceId) ?? [];
    const selected =
      entry.instanceId === props.activeInstanceId
        ? resolveModelPickerSelectedModel({
            driverKind: entry.driverKind,
            model: props.model,
            options,
          })
        : undefined;
    const badge = shouldShowInstanceBadge(entry, props.instanceEntries)
      ? resolveProviderInstanceInitials(entry, props.instanceEntries)
      : undefined;
    return options
      .filter(
        (option) =>
          keys.has(providerModelKey(entry.instanceId, option.slug)) &&
          !option.isUnavailable &&
          !entry.snapshot.subProviders?.some(
            (sub) => sub.name === option.subProvider && sub.unavailableReason !== undefined,
          ),
      )
      .map((option) => ({
        entry,
        option,
        badge,
        label: badge
          ? `${entry.displayName} · ${getTriggerDisplayModelName(option, entry.driverKind)}`
          : option.name,
        active: selected?.slug === option.slug,
        disabled:
          props.disabled ||
          (props.lockedProvider !== null &&
            (entry.driverKind !== props.lockedProvider ||
              (!!props.lockedContinuationGroupKey &&
                props.lockedContinuationGroupKey !== entry.continuationGroupKey))) ||
          !!props.getModelDisabledReason?.(entry.instanceId, option.slug),
      }));
  });
  if (!picks.length) return <ProviderModelPicker {...props} />;

  const select = (pick: (typeof picks)[number]) => {
    if (!pick.disabled && !pick.active)
      props.onInstanceModelChange(pick.entry.instanceId, pick.option.slug);
  };
  const onWheel = (event: WheelEvent) => {
    if (
      event.ctrlKey ||
      !event.deltaY ||
      Math.abs(event.deltaX) > Math.abs(event.deltaY) ||
      props.open
    )
      return;
    const available = picks.filter((pick) => !pick.disabled);
    if (!available.length) return;
    event.preventDefault();
    const elapsed = event.timeStamp - lastWheel.current;
    lastWheel.current = event.timeStamp;
    if (elapsed < 100 && Math.abs(event.deltaY) < 80) return;
    const direction = Math.sign(event.deltaY);
    const index = available.findIndex((pick) => pick.active);
    const start = index < 0 && direction < 0 ? 0 : index;
    const next = available[(start + direction + available.length) % available.length];
    if (next) select(next);
  };
  return (
    <div
      className="flex min-w-0 items-center"
      ref={(node) => {
        node?.addEventListener("wheel", onWheel, { passive: false });
        return () => node?.removeEventListener("wheel", onWheel);
      }}
    >
      <div className="hidden max-w-[calc(100%-7rem)] shrink-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] @min-[20rem]/model-bar:flex">
        {picks.map((pick) => (
          <Tooltip key={providerModelKey(pick.entry.instanceId, pick.option.slug)}>
            <TooltipTrigger
              render={
                <ComposerControl
                  ref={pick.active ? revealActivePick : undefined}
                  className="min-w-7 px-1 pointer-coarse:after:min-w-0 aria-pressed:bg-foreground/15"
                  aria-label={pick.label}
                  aria-pressed={pick.active}
                  disabled={pick.disabled}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => select(pick)}
                />
              }
            >
              <ProviderInstanceIcon
                driverKind={pick.entry.driverKind}
                displayName={pick.entry.displayName}
                accentColor={pick.entry.accentColor}
                acpRegistryAgentId={pick.entry.acpRegistryAgentId}
                acpRegistryIconUrl={pick.entry.acpRegistryIconUrl}
                size="compact"
                showBadge={!!pick.badge}
                badgeText={pick.badge}
                indicatorBackground={props.instanceIndicatorBackground ?? "var(--contrast-input)"}
                iconClassName="size-4 mx-0!"
              />
            </TooltipTrigger>
            <TooltipPopup side="top" describesTrigger={false}>
              {pick.label}
            </TooltipPopup>
          </Tooltip>
        ))}
      </div>
      <ProviderModelPicker
        {...props}
        triggerClassName={cn(
          props.triggerClassName,
          "@min-[20rem]/model-bar:w-44 @min-[20rem]/model-bar:[&_[data-chat-provider-model-picker-label]]:flex-initial",
          picks.some((pick) => pick.active) &&
            "@min-[20rem]/model-bar:[&_[data-chat-provider-model-picker-icon]]:hidden",
        )}
        triggerSuffix={
          <>
            {props.triggerSuffix}
            <ChevronDownIcon className="hidden size-3 @min-[20rem]/model-bar:block" />
          </>
        }
      />
    </div>
  );
}
