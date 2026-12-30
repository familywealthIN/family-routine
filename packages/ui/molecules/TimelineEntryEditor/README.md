# TimelineEntryEditor

A molecule component for editing timeline entries with title, description (Markdown), period name, and date display.

## Usage

```vue
<v-timeline dense>
  <TimelineEntryEditor
    v-for="(entry, index) in entries"
    :key="index"
    :title.sync="entry.title"
    :description.sync="entry.description"
    :periodName="entry.periodName"
    :date="entry.date"
    :color="getTimelineColor(entry.period)"
    :editorKey="index"
  />
</v-timeline>
```

## Props

| Prop | Type | Required | Default | Description |
|------|------|----------|---------|-------------|
| title | String | No | '' | Goal title (editable) |
| description | String | No | '' | Goal description in Markdown |
| periodName | String | Yes | - | Display name (e.g., "Week 1", "January") |
| date | String | Yes | - | Date string (e.g., "2025-W01", "2025-01") |
| color | String | No | 'primary' | Timeline dot color |
| editorKey | String/Number | No | 0 | Key for forcing editor refresh |
| editorConfig | Object | No | Default config | `placeholder`, `minHeight`, `maxHeight` for the MarkdownEditor |

## Events

| Event | Payload | Description |
|-------|---------|-------------|
| update:title | String | Emitted when title changes |
| update:description | String | Emitted when description changes |

## Features

* **Inline editing**: Title and description editable in place
* **Markdown support**: `@routine-notes/markdown-editor` for rich text descriptions
* **Compact design**: The editor's `compact` variant, no block handles
* **Color-coded dots**: Visual period differentiation
* **Sync modifiers**: Two-way binding with `.sync`

## Editor Configuration

Defaults, on top of the editor's `compact` variant:

```javascript
{
    minHeight: '72px', // Match v-textarea (3 rows)
    maxHeight: '120px', // Prevent excessive height
    placeholder: 'Enter goal description...',
}
```

## Color Mapping

Period-based color coding:

```javascript
getTimelineColor(period) {
    switch (period) {
        case 'day':
            return 'success';
        case 'week':
            return 'primary';
        case 'month':
            return 'warning';
        case 'year':
            return 'info';
        default:
            return 'primary';
    }
}
```

## Integration with AiSearchModal

Extracted from AiSearchModal template lines 272-313:

```vue
<!-- BEFORE: Monolithic template -->
<v-timeline-item
  v-for="(entry, index) in milestoneData.entries"
  :key="index"
  :color="getTimelineColor(entry.period)"
  small
>
  <!-- ~40 lines of inline editing UI -->
</v-timeline-item>

<!-- AFTER: Clean molecule usage -->
<TimelineEntryEditor
  v-for="(entry, index) in milestoneData.entries"
  :key="index"
  :title.sync="entry.title"
  :description.sync="entry.description"
  :periodName="entry.periodName"
  :date="entry.date"
  :color="getTimelineColor(entry.period)"
  :editorKey="editorKey"
/>
```

## Markdown Rendering

The editor shows formatted text as it is typed and stores markdown. See
`packages/markdown-editor/README.md` for everything it understands.

## Use Cases

* Milestone plan editing (week/month/year entries)
* Goal timeline visualization
* Multi-step project planning
* Curriculum/course breakdown
* Quarterly goal planning

## Accessibility

* Semantic timeline structure (Vuetify)
* Label for description editor
* Keyboard navigation in text fields
* Contrast-compliant colors
* Screen reader friendly

## Dependencies

* `@routine-notes/markdown-editor` - Markdown editor component
* `vuetify` - Timeline components and text fields
