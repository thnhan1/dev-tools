# Forest UI Design System Guide

Compact, focus-inspired design system based on warm organic tones and forest green accents.

## Color Palette

```css
:root {
  --bg-color: #F5F1E8;       /* Warm Sand Background */
  --card-bg: #FFFFFF;        /* Pure White Container */
  --forest-dark: #1F3A29;    /* Deep Forest Green (Text & Headers) */
  --forest-primary: #386641; /* Leaf Green (Primary Buttons & Accents) */
  --forest-hover: #2A4D31;   /* Darker Leaf Green (Button Hover) */
  --forest-light: #E8F0E9;   /* Muted Green Tint (Icon Boxes & Highlights) */
  --text-main: #1C2B20;      /* Dark Charcoal-Green Body Text */
  --text-muted: #5C6B60;     /* Muted Secondary Text */
  --border-color: #E2DBD0;   /* Soft Sand Border */
  --input-bg: #FAF8F5;      /* Light Off-White Input Fill */
  --accent-gold: #D4A373;    /* Warm Gold Accent Dot */
}
```

## Typography & Spacing

- **Font Family**: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`
- **Popup Width**: `280px` (Compact extension size)
- **Body Padding**: `10px`
- **Card Padding**: `12px`
- **Border Radius**:
  - Container / Cards: `14px`
  - Inputs & Buttons: `8px`
  - Icon Boxes: `8px`
- **Gap & Margins**:
  - Header Gap: `8px`
  - Field Margin Bottom: `10px`
  - Inner Element Gaps: `4px` to `6px`

## Component Specifications

### 1. Card Container
- Background: `var(--card-bg)`
- Border: `1px solid var(--border-color)`
- Shadow: `0 4px 14px rgba(31, 58, 41, 0.06)`
- Radius: `14px`

### 2. Header & Icon Box
- Icon Box Size: `32px x 32px`
- Icon Box Background: `var(--forest-light)`
- Header Title: `14px`, `font-weight: 700`, color `var(--forest-dark)`
- Subtitle: `10px`, color `var(--text-muted)`

### 3. Inputs
- Padding: `8px 10px`
- Font Size: `12px`
- Focus State: `border-color: var(--forest-primary)`, box-shadow `0 0 0 2px rgba(56, 102, 65, 0.15)`

### 4. Primary Button
- Padding: `8px 12px`
- Background: `var(--forest-primary)`
- Font Size: `13px`, `font-weight: 600`
- Shadow: `0 2px 8px rgba(56, 102, 65, 0.2)`
- Hover: `background: var(--forest-hover)`, box-shadow `0 4px 12px rgba(56, 102, 65, 0.25)`

### 5. Footer Note
- Font Size: `10px`
- Accent Dot Size: `5px x 5px`, background `var(--accent-gold)`, `border-radius: 50%`
