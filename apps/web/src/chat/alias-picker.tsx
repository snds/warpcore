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
import { modelName } from "./provenance";

/** Chooses a task, not a model, and shows which models that means right now. */
export function AliasPicker({ aliases, value, onChange }: { aliases: AliasInfo[]; value: string | null; onChange: (alias: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="outline" size="sm" disabled={aliases.length === 0} aria-label={value ? `Alias: ${value}. Change alias.` : "No aliases available"} />}
      >
        {value ?? "No aliases"}
        <Icon name="unfold_more" data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent align="start" side="top">
        <Command value={value ?? undefined}>
          <CommandInput placeholder="Find an alias" aria-label="Find an alias" />
          <CommandList>
            <CommandEmpty>No alias matches that.</CommandEmpty>
            <CommandGroup>
              {aliases.map((alias) => (
                <CommandItem
                  key={alias.alias}
                  value={alias.alias}
                  keywords={[alias.description, modelName(alias.model), modelName(alias.fallback)]}
                  data-checked={alias.alias === value ? "true" : undefined}
                  onSelect={() => {
                    onChange(alias.alias);
                    setOpen(false);
                  }}
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium">{alias.alias}</span>
                    <span className="text-xs text-muted-foreground">{alias.description}</span>
                    <span className="text-xs text-muted-foreground">{modelName(alias.model)}</span>
                    {alias.model !== alias.fallback && (
                      <span className="text-xs text-muted-foreground">Fallback: {[...(alias.hosted ?? []), alias.fallback].map(modelName).join(", then ")}</span>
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
