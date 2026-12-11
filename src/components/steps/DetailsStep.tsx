import { memo } from "react";
import type { ClassInfo } from "../../types";
import ClassPicker from "../ClassPicker";

interface Props {
  author: string;
  description: string;
  setField: (field: "name" | "author" | "description", value: string) => void;
  classes: ClassInfo[];
  selectedClass: number | null;
  selectedAsc: string | null;
  newAscIds: Set<string>;
  onSelectClass: (idx: number | null) => void;
  onSelectAsc: (id: string | null) => void;
  hasAllocations: boolean;
}

function DetailsStep({ author, description, setField, hasAllocations, ...picker }: Props) {
  return (
    <div className="pane pane--class">
      <ClassPicker {...picker} />
      {hasAllocations && <p className="pane__hint">Switching class clears the passives you've allocated.</p>}

      <h3 className="pane__heading">About this build</h3>
      <label className="field">
        <span className="field__label">Author</span>
        <input value={author} onChange={(e) => setField("author", e.target.value)} placeholder="Your name or handle" />
      </label>
      <label className="field">
        <span className="field__label">Description</span>
        <textarea
          value={description}
          rows={3}
          onChange={(e) => setField("description", e.target.value)}
          placeholder="How it plays, what it needs, when it comes online"
        />
      </label>
    </div>
  );
}

export default memo(DetailsStep);
