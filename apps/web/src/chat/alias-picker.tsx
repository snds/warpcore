import { useState } from "react";
import {
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Icon,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@unicron/ui";
import type { AliasInfo } from "@warpcore/contracts";
import { aliasLabel, AUTO } from "./auto-alias";
import { modelName } from "./provenance";

/**
 * Chooses a task, not a model, and shows which models that means right now. `choice` is what the
 * person picked, which may be Auto, and `value` is the alias that means for this conversation.
 */
export function AliasPicker({ aliases, choice, value, onChange }: { aliases: AliasInfo[]; choice: string; value: string | null; onChange: (choice: string) => void }) {
  const [open, setOpen] = useState(false);
  const label = value ? aliasLabel(value) : null;
  const auto = choice === AUTO;
  const pick = (next: string) => {
    onChange(next);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            disabled={aliases.length === 0}
            aria-label={label ? `Alias: ${auto ? `Auto, ${label}` : label}. Change alias.` : "No aliases available"}
          />
        }
      >
        {label ? (auto ? `Auto · ${label}` : label) : "No aliases"}
        <Icon name="chevron--sort" data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent align="start" side="top">
        <Command value={choice}>
          <CommandInput placeholder="Find an alias" aria-label="Find an alias" />
          <CommandList>
            <CommandEmpty>No alias matches that.</CommandEmpty>
            <CommandGroup>
              <CommandItem value={AUTO} keywords={["automatic"]} data-checked={auto ? "true" : undefined} onSelect={() => pick(AUTO)}>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium">Auto</span>
                  <span className="text-xs text-support-foreground">Coding if your first message has code, a file or an error. General otherwise.</span>
                </span>
              </CommandItem>
              {aliases.map((alias) => (
                <CommandItem
                  key={alias.alias}
                  value={alias.alias}
                  keywords={[alias.description, modelName(alias.model), modelName(alias.fallback)]}
                  data-checked={!auto && alias.alias === value ? "true" : undefined}
                  onSelect={() => pick(alias.alias)}
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium">{aliasLabel(alias.alias)}</span>
                    <span className="text-xs text-support-foreground">{alias.description}</span>
                    <span className="text-xs text-support-foreground">{modelName(alias.model)}</span>
                    {alias.model !== alias.fallback && (
                      <span className="text-xs text-support-foreground">Fallback: {[...(alias.hosted ?? []), alias.fallback].map(modelName).join(", then ")}</span>
                    )}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
