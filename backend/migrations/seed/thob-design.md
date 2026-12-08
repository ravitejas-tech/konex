---
name: Thob
description: Dark-first marketing site for Thob's 3D, AR and AI product-customization platform.
colors:
  ember: "#ee6d11"
  ember-soft: "#f28d45"
  ember-light: "#f5aa75"
  ember-deep: "#ba550d"
  ember-mist: "#f9caa9"
  void: "#020203"
  ink: "#0d0d0d"
  graphite: "#161618"
  slate-line: "#3d3d42"
  iron: "#65656c"
  ash: "#a0a0a7"
  fog: "#cacace"
  cloud: "#dfdfe2"
  bone: "#f2f2f3"
  paper: "#fcfcfd"
  white: "#ffffff"
typography:
  display:
    fontFamily: "Nunito, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "60px"
    fontWeight: 700
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Nunito, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(1.9rem, 4vw, 3rem)"
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  headline-accent:
    fontFamily: "Nunito, Inter, ui-sans-serif, system-ui, sans-serif"
    fontWeight: 400
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Nunito, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Nunito, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 500
    lineHeight: 1.5
  label:
    fontFamily: "Nunito, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    letterSpacing: "0.14em"
rounded:
  sm: "4px"
  md: "6px"
  xl: "12px"
  2xl: "16px"
  3xl: "24px"
  full: "9999px"
spacing:
  xs: "8px"
  sm: "16px"
  md: "32px"
  lg: "48px"
  xl: "96px"
  section-y: "clamp(52px, 7vw, 92px)"
  frame-gutter-mobile: "32px"
  frame-gutter-desktop: "calc(100% / 7)"
components:
  button-cta:
    backgroundColor: "{colors.ember}"
    textColor: "{colors.void}"
    rounded: "{rounded.full}"
    padding: "14px 24px"
  button-cta-hover:
    backgroundColor: "{colors.ember-soft}"
  button-secondary-dark:
    backgroundColor: "transparent"
    textColor: "{colors.bone}"
    rounded: "{rounded.full}"
    padding: "14px 24px"
  button-secondary-light:
    backgroundColor: "transparent"
    textColor: "{colors.void}"
    rounded: "{rounded.full}"
    padding: "14px 24px"
  button-utility:
    backgroundColor: "{colors.bone}"
    textColor: "{colors.void}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "8px 16px"
  card-dark:
    backgroundColor: "{colors.graphite}"
    textColor: "{colors.bone}"
    rounded: "{rounded.3xl}"
    padding: "40px"
  card-light:
    backgroundColor: "{colors.white}"
    textColor: "{colors.void}"
    rounded: "{rounded.3xl}"
    padding: "32px"
  badge:
    backgroundColor: "{colors.cloud}"
    textColor: "{colors.void}"
    rounded: "{rounded.sm}"
    padding: "2px 10px"
  eyebrow:
    textColor: "{colors.ember}"
    typography: "{typography.label}"
  nav-bar:
    backgroundColor: "{colors.void}"
    textColor: "{colors.fog}"
    height: "96px"
---

# Design System: Thob

## Overview

**Creative North Star: "The Lit Workshop"**

Thob sells 3D, AR and AI tools that let shoppers configure real products. The site reads like a dark studio with one warm work-light on the product. Near-black space holds the 3D model, the video, and the headline. One ember orange marks the next action and the key words of each heading.

Pages alternate between a dark tone and a light paper tone, section by section. The rhythm keeps long pages readable and gives product renders two kinds of stage. Every section shares one page frame, so the nav, headings, and media align to the same left and right edge.

The type is a single rounded sans (Nunito). Headings are medium weight and tight. The accent words switch to orange italic at regular weight, which gives the voice its signature. Surfaces are flat with hairline borders; depth comes from tone, not shadow.

**Key Characteristics:**
- Dark-first. The site has no light mode, only light sections.
- One accent hue (ember orange) on a cool grey neutral ramp.
- Dark and light sections alternate down the page.
- Pill CTAs, large-radius cards, hairline borders.
- Real product media (3D, video, renders) leads; decoration follows.

## Colors

A cool, near-neutral grey ramp carries one warm ember accent.

### Primary
- **Ember** (#ee6d11): the brand accent. Use it for the main CTA fill, the eyebrow label and rule, accent words in headings, link underlines, focus outlines, and the range-slider fill.
- **Ember Soft** (#f28d45): CTA hover fill.
- **Ember Light** (#f5aa75): link hover text on dark sections.
- **Ember Deep** (#ba550d): link hover text on light sections.
- **Ember Mist** (#f9caa9): the soft focus halo on the range slider.

### Neutral
- **Void** (#020203): default page background, dark section background, and text on Ember buttons.
- **Ink** (#0d0d0d): a slightly lifted black for page and navbar backdrops.
- **Graphite** (#161618): card surface on dark sections.
- **Slate Line** (#3d3d42): hairline borders and rules on dark sections.
- **Iron** (#65656c): secondary text on light sections, and secondary-button borders on dark.
- **Ash** (#a0a0a7): muted text on dark sections only.
- **Fog** (#cacace): body text on dark sections.
- **Cloud** (#dfdfe2): borders and rules on light sections; badge fill.
- **Bone** (#f2f2f3): headings on dark sections; utility-button fill.
- **Paper** (#fcfcfd): light section background.
- **White** (#ffffff): card surface on light sections.

### Named Rules
**The One Ember Rule.** Ember is the only hue. Do not add a second accent color for emphasis, status, or decoration.

**The Ember-on-Paper Rule.** Orange text on a light section reaches only about 3:1. On light sections, keep text Void and show links with an Ember underline.

**The Tone Pair Rule.** Pick text colors from the tone map. Dark sections use Bone headings, Fog body, Ash muted. Light sections use Void headings and Iron body and muted.

## Typography

**Display Font:** Nunito (with Inter, then system-ui)
**Body Font:** Nunito
**Label Font:** Nunito, wide-tracked

**Character:** One rounded humanist sans does every job. The soft terminals make technical product claims feel friendly. The orange italic accent adds the only change of voice.

### Hierarchy
- **Display** (700, 32px mobile to 60px at md, tight tracking): the page `h1` in heroes.
- **Headline** (500, clamp(1.9rem, 4vw, 3rem), leading 1.25, tight tracking): every section heading. Put the key phrase in Headline Accent.
- **Headline Accent** (400 italic, Ember, -0.03em): the orange words at the end of a section heading.
- **Title** (700, 1.5rem to 1.875rem): card and sub-section headings.
- **Body** (500, 1rem to 1.125rem at md, leading 1.5): section ledes and paragraphs. Keep ledes to about 48rem wide.
- **Label** (500, 0.8125rem, 0.14em tracking): the Eyebrow above a heading, in Ember with an 18px rule before it.

### Named Rules
**The Accent Tail Rule.** A section heading has a plain lead and an optional accent tail. Only the tail is orange and italic. Never color a whole heading.

**The Medium Headline Rule.** Section headlines use weight 500, not bold. Bold belongs to Display and Title.

## Layout

The page uses a seven-column frame (`--site-columns: 7`). Below md, the frame has a 32px side gutter. From md up, the gutter is one column (100% / 7) on each side, so content spans the middle five columns. The nav and every section use the same `site-frame` edges.

Sections stack full-width and alternate dark and light tones. Vertical padding uses clamp(52px, 7vw, 92px) for bands and up to 96px for large sections. Section headers center by default; CTA bands and split blocks align to the start.

Breakpoints follow Tailwind defaults, plus `nav` at 80rem. Below 80rem, the header shows the menu button instead of the full nav. The 3D model stage shows a static image below 768px.

Common gaps are 8px, 16px, and 32px. Use 48px and 64px between large groups.

## Elevation & Depth

The system is flat. Depth comes from tone: Void page, Graphite card, Slate Line border on dark; Paper page, White card, Cloud border on light. Light cards may carry a faint `shadow-sm`. The sticky header uses a translucent Void backdrop (80% opacity) with a medium blur. Translucent white panels (3% white with a 10% white border) appear over imagery on dark sections.

### Named Rules
**The Hairline Rule.** Separate surfaces with a 1px border in the tone's rule color. Do not lift them with heavy shadows.

## Shapes

Corners are generous and soft. Cards and media use 24px. Images inside cards and smaller tiles use 16px. CTAs and chips are full pills. Utility buttons and menus use a small 6px radius, and badges use 4px. Use the `rounded-mask-fix` utility when a rounded container must clip video or 3D content in Safari.

## Components

### Buttons
Confident pills with an arrow.
- **Shape:** full pill (9999px).
- **CTA:** Ember fill, Void text, 16px medium, 14px by 24px padding, a trailing "→".
- **Hover / Focus:** fill shifts to Ember Soft. Focus shows a 2px Ember outline with a 2px offset.
- **Secondary:** transparent with a 1px border. Use an Iron border and Bone text on dark sections. Use a Fog border and Void text on light sections. The border turns Ember on hover.
- **Utility:** a compact 6px-radius button (36px tall, 14px text) in Bone or Ember. Use it inside tools and forms, not as a page CTA.

### Cards / Containers
- **Corner Style:** 24px.
- **Background:** Graphite on dark; White on light.
- **Shadow Strategy:** flat; see Elevation & Depth.
- **Border:** 1px Slate Line on dark; 1px Cloud on light.
- **Internal Padding:** 24px on mobile, 32px to 40px from md up.

### Chips and Badges
- **Badge:** small 4px-radius tag, Cloud fill with Void text, or an outline variant with a Slate Line border and Fog text.
- **Solution chips:** native checkboxes styled as pills in the contact-sales form.

### Navigation
- **Style:** sticky 96px header on a blurred, 80% Void backdrop.
- **Menus:** dropdowns on Void with a Slate Line border and 6px radius. Items use Fog text and turn Paper on a soft Slate Line hover.
- **Mobile:** below 80rem, a menu button opens the mobile nav.
- **Home:** the header stays hidden until the intro reveals the wordmark.

### Eyebrow (signature)
A short Ember label over each section heading, led by an 18px Ember rule. The Eyebrow, the medium headline with its italic Ember tail, and the lede form one `SectionHeader` unit. Reuse that unit for every section.

### Range Slider (signature)
A 6px track filled with Ember up to the thumb and Cloud beyond it. The thumb is a white 24px disc with a 2px Ember ring. On focus, it gains a 5px Ember Mist halo.

## Do's and Don'ts

### Do:
- **Do** wrap every home section in the section shell with a `dark` or `light` tone, and alternate them.
- **Do** take heading, body, muted, card, rule, and link colors from the tone map for the current section.
- **Do** use the `SectionHeader` unit (Eyebrow, Headline with Accent tail, lede) at the top of each section.
- **Do** keep content inside the `site-frame` edges.
- **Do** give every interactive element a visible focus state; use a 2px Ember outline.
- **Do** turn off looping motion under `prefers-reduced-motion`.

### Don't:
- **Don't** add a second accent hue, or use Ember as body text on light sections.
- **Don't** use Ash or `neutral-600` for text on Paper; they fall below 4.5:1.
- **Don't** rely on the base `h2`/`p` colors in light sections; set Void and Iron explicitly.
- **Don't** add filters to client logos; show them as supplied.
- **Don't** add drop shadows to separate surfaces; use a hairline border.
- **Don't** copy the kiosk pages' hard-coded oranges (#ff6900) or greys into the main site.
