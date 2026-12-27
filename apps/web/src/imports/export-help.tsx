import { AdaptiveDialog, Button, Icon, IconTile, ListRow } from "@unicron/ui";
import { RowGroup } from "../shell/row-group";

/** Getting a Claude export: it comes by email, so it's the one thing here Warpcore can't do for the person. */
export function ExportHelp({ here, onChoose, onClose }: { here: boolean; onChoose: () => void; onClose: () => void }) {
  return (
    <AdaptiveDialog
      open
      size="review"
      title="Get your Claude export"
      description="Claude makes a file of your chats and projects."
      onOpenChange={(open) => !open && onClose()}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button onClick={onChoose}>Choose file</Button>
        </>
      }
    >
      <RowGroup label="Steps">
        <ListRow
          role="listitem"
          metaStyle="plain"
          leading={<IconTile icon="launch" size="m" />}
          title="Ask Claude for it"
          meta="Settings, Privacy, Export data"
          action={
            <Button variant="secondary" size="sm" nativeButton={false} render={<a href="https://claude.ai/settings/data-privacy-controls" target="_blank" rel="noreferrer" />}>
              <Icon name="launch" />
              Open Claude
            </Button>
          }
        />
        <ListRow role="listitem" metaStyle="plain" leading={<IconTile icon="email" size="m" />} title="Download it from the email" meta={here ? "Leave it in Downloads. The link lasts a day." : "The link lasts a day."} />
        <ListRow role="listitem" metaStyle="plain" leading={<IconTile icon="download" size="m" />} title={here ? "Come back here" : "Choose the file"} meta={here ? "Warpcore finds the file and offers to import it." : "It's the .zip, as it came."} />
      </RowGroup>
    </AdaptiveDialog>
  );
}
