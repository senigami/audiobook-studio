import React from 'react';
import type { BookTemplateSummary } from '@/types';

/** "Start from" picker on the New book sheet; absent while there are no templates. */
export const NewBookTemplateField: React.FC<{
  templates: BookTemplateSummary[];
  value: string;
  onChange: (templateId: string) => void;
}> = ({ templates, value, onChange }) => {
  if (templates.length === 0) return null;
  return (
    <div>
      <label htmlFor="new-book-template" className="label-uppercase-sm">Start from</label>
      <select
        id="new-book-template"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="project-library-form-input"
      >
        <option value="">Blank book</option>
        {templates.map((template) => (
          <option key={template.id} value={template.id}>{template.name}</option>
        ))}
      </select>
    </div>
  );
};
