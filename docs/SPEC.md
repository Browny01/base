# Base — Complete Rebuild & Product Specification

## 1. Mission

Completely rebuild Base from scratch as a premium, exceptionally fast, local-first personal and business operating system.

Base should become the central application I use every day to manage my entire life, including my businesses, projects, knowledge, interests, ambitions, education, finances, habits, routines and personal development.

It should eliminate the need to constantly switch between applications such as:

- Notion
- Obsidian
- Todoist
- Things 3
- Habitify
- Google Keep
- Apple Notes
- Day One
- Trello
- Linear
- Personal spreadsheets
- Goal trackers
- Learning trackers
- Calendar and planning applications

Base should not feel like a collection of separate productivity applications bundled together. It must feel like a single, intelligently interconnected operating system for managing information, time, responsibilities and ambitions.

The three fundamental pillars of Base are:

1. Exceptional design and user experience.
2. Exceptional speed and responsiveness.
3. Deep flexibility and interconnectedness.

All three are equally important. Do not sacrifice one unnecessarily to achieve another.

## 2. Rebuild strategy

Inspect the existing Base repository before making changes.

Identify reusable branding, logos, assets, configurations and genuinely useful functionality, but do not allow the existing architecture or implementation to unnecessarily constrain the rebuild.

Treat this as an entirely new product.

Preserve the previous implementation through a backup branch or other safe version-control mechanism.

Do not permanently delete existing user data.

Establish the new architecture, design system and data model before implementing substantial functionality.

## 3. Primary visual design references

This section is a fundamental product requirement, not an optional suggestion.

Base's visual identity must be heavily inspired by the following three applications, in this exact order of importance:

### Linear — 65% design influence

Linear is the dominant visual reference for Base.

Study Linear's actual application interface, rather than simply its marketing website.

Take inspiration from:

- Overall application structure
- Sidebar layout and navigation
- Compact information density
- Typography and font hierarchy
- Neutral colour palettes
- Dark and light modes
- Subtle borders and separators
- Contextual toolbars
- Breadcrumb navigation
- Dropdown menus
- Context menus
- Command palette
- Search experience
- Tables and list views
- Project management interfaces
- Keyboard shortcuts
- Hover states
- Selection states
- Dialogs and popovers
- Smooth transitions
- Micro-interactions
- Loading behaviour
- Responsive layouts
- Attention to small design details

Base should immediately feel visually related to the quality, refinement and intentionality of Linear.

It should not resemble a generic SaaS dashboard.

### Craft — 20% design influence

Craft should primarily influence Base's document editing, personal organisation and content presentation experiences.

Take inspiration from:

- Document layouts
- Rich text editing
- Beautiful typography
- Content blocks
- Page organisation
- Document cards
- Nested content
- Writing experience
- Personal dashboards
- Page customisation
- Smooth content interactions
- Subtle animations
- Visual presentation of information

Documents should feel enjoyable to create, organise and revisit.

Avoid allowing Craft-inspired decorative elements to overwhelm the compact, functional Linear-inspired application shell.

### Notion — 15% design influence

Notion should primarily influence Base's flexibility, information architecture and workspace functionality.

Take inspiration from:

- Block-based editing
- Nested pages
- Flexible workspaces
- Custom databases
- Database properties
- Linked database views
- Relationships and rollups
- Page templates
- Slash commands
- Drag-and-drop organisation
- Custom views
- Inline editing
- User-defined information structures

Base should provide much of Notion's flexibility without inheriting its perceived sluggishness, unnecessary loading delays or inconsistent performance.

### Design conflict resolution

Whenever these design references conflict:

- Linear determines the overall visual language.
- Craft determines the document and content experience.
- Notion determines flexible information organisation and database functionality.
- Base's own design system maintains consistency across everything.

Do not make individual modules look like entirely different applications.

Do not copy proprietary branding, logos, assets or source code.

Use these applications as design references while establishing Base's own recognisable identity.

## 4. Additional selective references

Use the following applications only when their specialised interactions are particularly relevant:

- Raycast: Command palette and keyboard-first interactions.
- Things 3: Task management and daily planning.
- Obsidian: Backlinks and knowledge graphs.
- Amie: Calendar and scheduling.
- Attio: Databases, contacts and CRM.
- Habitify: Habit tracking.
- Heptabase: Visual knowledge canvases.
- Day One: Journaling.
- Copilot Money: Financial tracking.
- Routine: Unified productivity workflows.

These references must never override Linear, Craft and Notion as the primary design direction.

## 5. Visual design philosophy

Base must feel:

- Premium
- Minimal
- Refined
- Modern
- Fast
- Native
- Calm
- Professional
- Intentional
- Consistent

The interface should prioritise information and functionality rather than decorative elements.

Use:

- Compact layouts
- Carefully selected typography
- Restrained accent colours
- Neutral background colours
- Subtle borders
- Small and consistent corner radii
- High-quality iconography
- Purposeful whitespace
- Clear visual hierarchy
- Contextual controls
- Consistent alignment
- Carefully designed empty states
- Appropriate information density

Avoid:

- Generic AI-generated interface designs
- Default shadcn dashboard aesthetics
- Excessive rounded cards
- Large decorative headings
- Excessive gradients
- Unnecessary glassmorphism
- Excessive shadows
- Oversized buttons
- Random accent colours
- Excessive whitespace
- Unnecessary icons
- Decorative charts
- Emoji-heavy interfaces
- Inconsistent styling between modules
- Marketing-style layouts inside the application

Do not wrap every piece of information inside a card.

Use borders, typography, grouping, spacing and alignment to create hierarchy instead.

## 6. Design system

Create a centralised design system before implementing individual modules.

Define design tokens for:

- Background surfaces
- Foreground colours
- Secondary text
- Muted text
- Accent colours
- Borders
- Hover states
- Selection states
- Focus states
- Semantic colours
- Typography
- Font sizes
- Font weights
- Line heights
- Spacing
- Corner radii
- Shadows
- Animation durations
- Animation easing
- Z-index hierarchy

Use CSS variables or an equivalent token system.

Every component must consume these shared tokens rather than independently defining styles.

Support:

- Light mode
- Dark mode
- System appearance
- Optional user-defined accent colours
- Adjustable interface density
- Adjustable text size
- Reduced-motion preferences

Dark mode must be intentionally designed, not automatically generated by inverting light-mode colours.

Use a carefully selected typography system, preferably a high-quality sans-serif font such as Inter, combined with platform-native fonts where appropriate.

Use a consistent icon library such as Lucide, supplemented by custom icons where necessary.

Build reusable components for buttons, inputs, menus, dialogs, tables, sidebars, toolbars, tabs, notifications, loading states and other common interactions.

## 7. Application shell

Design the application shell primarily around Linear's desktop interface.

### Left sidebar

Include:

- Workspace switcher
- Global navigation
- Pinned pages
- Favourite items
- Custom sections
- Nested pages
- Active projects
- Recently opened content
- Settings access

The sidebar should be collapsible, resizable and customisable.

Users should be able to reorder sections, hide unused modules and organise their own navigation.

### Main content area

Include:

- Breadcrumbs
- Contextual toolbar
- Page title
- Relevant actions
- View switchers
- Main content
- Optional tabs

Do not force every module into an identical dashboard template. Allow different content structures while maintaining consistent visual styling.

### Right sidebar

Provide an optional contextual inspector for:

- Properties
- Backlinks
- Related items
- Activity history
- Comments
- Document outline
- Project information
- Task details

The inspector should be resizable and collapsible.

### Additional shell functionality

Support:

- Multiple tabs
- Split views
- Keyboard navigation
- Global search
- Command palette
- Window management
- Drag-and-drop
- Native-feeling context menus
- Focus mode
- Navigation history
- Recently visited pages

Preserve relevant UI state when users navigate away and return.

## 8. User experience requirements

Base must be exceptionally intuitive despite its extensive functionality.

Prioritise progressive disclosure: simple actions should be immediately accessible, while advanced functionality should remain available without cluttering the interface.

### Interaction principles

- Minimise the number of clicks required for common actions.
- Allow users to edit information directly wherever practical.
- Make frequently used actions discoverable.
- Provide keyboard shortcuts for repetitive actions.
- Preserve selection and scroll position during navigation.
- Avoid unnecessary confirmation dialogs.
- Provide undo for reversible actions.
- Use confirmations for irreversible or destructive actions.
- Make dragging and dropping predictable.
- Provide immediate feedback when users interact with controls.
- Maintain context when opening dialogs or detail panels.
- Avoid navigating users away from their work unnecessarily.
- Make forms forgiving and easy to complete.
- Preserve unfinished drafts.
- Handle errors gracefully without losing user input.

### Keyboard-first experience

Implement a comprehensive keyboard interaction system.

Examples:

- Command/Ctrl + K: Universal command palette.
- Command/Ctrl + P: Quick page navigation.
- Command/Ctrl + N: Create a new item based on context.
- Command/Ctrl + F: Search current content.
- Command/Ctrl + Z: Undo.
- Escape: Close the current overlay or deselect.
- Slash: Open contextual editor commands.
- Arrow keys: Navigate lists, menus and search results.

Provide a discoverable shortcut reference and avoid overriding native operating-system shortcuts unnecessarily.

## 9. Animation and motion design

Animations are a core part of Base's user experience.

The application should feel smooth, responsive and alive without becoming slow, distracting or excessively animated.

Take inspiration from Linear's restrained micro-interactions and Craft's polished content transitions.

### Animation philosophy

Animations should communicate:

- What changed
- Where an element came from
- Where an element went
- Whether an action succeeded
- Which element is currently active
- How different interface elements relate spatially

Animations must never artificially delay functionality.

### Motion duration guidelines

Use these approximate duration ranges:

- Button press feedback: 60–100ms
- Hover transitions: 80–120ms
- Checkbox interactions: 100–160ms
- Tooltip appearance: 100–160ms, excluding any intentional hover delay
- Dropdown menus: 120–180ms
- Popovers: 120–200ms
- Dialog transitions: 160–220ms
- Tab transitions: 120–180ms
- Sidebar collapse: 180–240ms
- Panel transitions: 180–250ms
- Layout reordering: 150–250ms
- Larger contextual transitions: 200–300ms

Treat these values as starting points. Adjust them based on actual interaction quality.

Avoid unnecessarily long animations.

### Required micro-interactions

Implement subtle animations for:

- Button presses
- Hover states
- Checkbox completion
- Task completion
- Menu opening and closing
- Dialog opening and closing
- Sidebar expansion and collapse
- Tab switching
- Dropdown selection
- Drag-and-drop reordering
- Database view switching
- Expanding and collapsing sections
- Notification appearance
- Search result selection
- Progress bar updates
- Command palette interactions
- Contextual inspector transitions
- Toggle switches
- Inline editing
- Creating new items

Task completion should feel satisfying without excessive celebration or distracting effects.

### Animation implementation

Prefer:

- Native CSS transitions for straightforward interactions.
- CSS transforms and opacity for smooth visual movement.
- The Web Animations API where appropriate.
- Motion for React or an equivalent animation library for complex layout and gesture interactions where justified.

Do not introduce an expensive animation dependency simply to animate ordinary hover states.

Avoid:

- Animating expensive layout properties unnecessarily.
- Recalculating large layouts on every animation frame.
- Heavy blur effects.
- Excessive background animations.
- Animating every element on every page.
- Page transitions that make navigation feel slower.
- Loading animations that replace immediately available content.
- Unnecessary spring effects or exaggerated bouncing.
- Keeping hidden animated components active in memory.

Animations must be interruptible where appropriate.

For example, opening a sidebar while it is still closing should reverse the transition naturally rather than waiting for the previous animation to finish.

Respect operating-system reduced-motion preferences.

## 10. Performance requirements

Performance is a fundamental product feature.

Base must feel substantially faster and more responsive than traditional browser-based productivity software.

It should feel native even if parts of its interface use web technologies.

### Initial performance targets

Use these as engineering targets on a defined reference machine, not unverified claims:

- Warm application launch: under 750ms where practical.
- Cold application launch: under 2 seconds.
- Common navigation response: under 100ms.
- Common local data queries: under 50ms.
- Search results for ordinary workspaces: under 150ms.
- Command palette appearance: under 100ms.
- Immediate visual feedback for user input.
- Smooth 60 FPS interactions on ordinary hardware.
- Support higher refresh rates where practical.
- Minimal idle CPU usage.
- Reasonable and monitored idle memory consumption.
- No unnecessary network requests for local functionality.

Benchmark desktop and web builds separately.

Establish a reference hardware configuration and record test conditions, workspace size and measured results.

If a target is unrealistic on supported hardware, investigate the cause, document the limitation and improve the implementation where possible.

### Frontend performance

Implement:

- Route-level code splitting.
- Lazy loading of heavy modules.
- Efficient component rendering.
- Carefully scoped state subscriptions.
- List and table virtualisation.
- Incremental data loading.
- Efficient caching.
- Background processing for expensive calculations.
- Memoisation where measurement shows a benefit.
- Efficient attachment previews.
- Asset optimisation.
- Minimal initial JavaScript bundles.

Avoid:

- Unnecessary component rerenders.
- Global state changes that rerender the entire application.
- Loading every workspace at startup.
- Loading every module before it is needed.
- Excessive dependencies.
- Heavy charts on invisible screens.
- Polling when event-based updates would work.
- Blocking the main thread.
- Large synchronous operations during typing or navigation.

### Database performance

Use efficient local persistence.

Implement:

- Appropriate indexes.
- Efficient pagination.
- Full-text search indexes.
- Transactional writes.
- Incremental migrations.
- Optimised relationship queries.
- Efficient aggregate calculations.
- Background indexing where appropriate.

Test the application using realistically large workspaces, including:

- 10,000+ notes.
- 50,000+ tasks.
- 100,000+ database records.
- Thousands of relationships.
- Large documents.
- Multiple workspaces.
- Significant numbers of attachments.

Do not design exclusively around small demonstration datasets.

### Perceived performance

Use:

- Optimistic updates where safe.
- Immediate interaction feedback.
- Cached content.
- Background synchronisation.
- Progressive rendering.
- Prefetching where beneficial.
- Context-preserving navigation.

Avoid displaying unnecessary loading spinners or skeleton screens when content is already locally available.

Typing, scrolling, dragging and navigation must remain responsive even while background operations are running.

## 11. Workspace architecture

Base should support independent personal and business workspaces.

Example workspaces:

- Personal
- Systemly
- Bridge
- Systemly Local
- Sherlock
- Base
- Stackly

These must be example configurations, not hardcoded product features.

Use a flexible organisational hierarchy:

Account → Workspace → Area → Project or Collection → Item

Support:

- Unlimited workspaces within practical resource limits.
- Nested areas.
- Projects.
- Collections.
- Pages.
- Custom databases.
- Workspace-specific dashboards.
- Workspace-specific settings.
- Workspace-specific templates.
- Cross-workspace search.
- Optional cross-workspace relationships.
- Global and workspace-specific views.
- Independent workspace backups.
- Future workspace collaboration and permissions.

Users must be able to manage personal and business information independently while optionally viewing relevant information across their workspaces.

## 12. Unified information model

All Base modules should share a coherent underlying information architecture.

Core entities should include:

- Pages
- Blocks
- Tasks
- Projects
- Areas
- Goals
- Habits
- Routines
- Events
- Journal entries
- Skills
- Interests
- People
- Organisations
- Resources
- Collections
- Custom records
- Financial transactions
- Attachments
- Tags
- Relationships

Provide common entity functionality where appropriate:

- Stable identifiers.
- Creation and modification timestamps.
- Workspace membership.
- Custom properties.
- Tags.
- References.
- Backlinks.
- Attachments.
- Relationships.
- Activity history.
- Archive states.
- Deletion and restoration.

Use a shared entity registry and relationship system, with appropriate specialised tables and domain models.

Do not force every entity into one generic database table if that would harm performance, correctness or maintainability.

## 13. Home and command centre

Create a customisable home experience that serves as the user's central command centre.

The default Home view should be inspired by Linear's compact interface and Craft's clean content presentation.

Available sections and widgets should include:

- Today's priorities
- Today's tasks
- Calendar events
- Upcoming deadlines
- Active projects
- Goal progress
- Daily habits
- Quick capture
- Recent notes
- Pinned pages
- Weekly overview
- Focus sessions
- Time allocation
- Financial summary
- Learning progress
- Journal prompt
- Custom database views

Allow users to rearrange, resize, add and remove widgets.

Support multiple dashboard presets, such as:

- Today
- Personal
- Business
- Weekly Review
- Custom

Avoid making the default Home page an overwhelming grid of oversized cards.

## 14. Documents and knowledge management

Combine Craft's document editing experience with Notion's flexibility and Obsidian's interconnected knowledge management.

Implement:

- Rich text editing.
- Markdown shortcuts.
- Block-based documents.
- Headings.
- Lists and checklists.
- Tables.
- Toggle blocks.
- Callouts.
- Quotes.
- Code blocks.
- Images and attachments.
- Columns.
- Mathematics.
- Embedded database views.
- Embedded charts.
- Linked pages.
- Wiki-style links.
- Mentions.
- Synced blocks.
- Drag-and-drop blocks.
- Slash commands.
- Page outlines.
- Document templates.
- Version history.
- Distraction-free writing.
- Automatic local saving.

Knowledge management should additionally support:

- Bidirectional links.
- Backlinks.
- Interactive knowledge graphs.
- Local graph views.
- Daily notes.
- Research notes.
- Permanent notes.
- Page aliases.
- Tags.
- Unlinked mentions.
- Orphaned notes.
- Related content.
- Flexible information structures.

Support organisational methodologies such as PARA and Zettelkasten without forcing either methodology on users.

Document editing must remain responsive even with extensive content.

## 15. Custom databases

Create a database system capable of replacing a significant portion of Notion's database functionality, with an interface more closely resembling Linear and Attio.

Support custom property types:

- Text
- Number
- Currency
- Date
- Date range
- Checkbox
- Select
- Multi-select
- Status
- Rating
- URL
- Email
- Person
- File
- Relationship
- Rollup
- Formula
- Progress
- Created time
- Modified time

Provide views including:

- Table
- Board
- List
- Gallery
- Calendar
- Timeline
- Chart
- Tree

Support:

- Filters.
- Sorting.
- Grouping.
- Saved views.
- Inline editing.
- Bulk editing.
- Conditional formatting.
- Templates.
- Relationships.
- Rollups.
- Aggregations.
- CSV import and export.
- Custom record layouts.
- Column resizing and reordering.

All views should reference the same underlying records.

Use a safe, restricted expression engine for formulas.

Large databases must remain responsive through efficient queries and virtualised rendering.

## 16. Tasks

Create a task-management experience inspired by Linear and Things 3.

Support:

- Tasks and subtasks
- Due dates
- Start dates
- Priorities
- Statuses
- Estimated duration
- Actual duration
- Recurring tasks
- Dependencies
- Reminders
- Labels
- Assignments
- Templates
- Completion history
- Batch editing
- Waiting-for statuses
- Someday lists

Provide views for:

- Inbox
- Today
- Upcoming
- Scheduled
- Overdue
- Completed
- Someday
- Projects
- Workspaces
- Eisenhower Matrix

Tasks should be accessible from projects, documents, goals, dashboards and calendars without duplicating information.

## 17. Projects and business management

Create a comprehensive project-management system primarily inspired by Linear.

Each project should support:

- Overview
- Description
- Objectives
- Status
- Priority
- Progress
- Tasks
- Milestones
- Roadmaps
- Backlogs
- Dependencies
- Timeline
- Documents
- Resources
- People
- Decisions
- Activity history
- Financial information
- Project reviews

Support both personal projects and business projects.

Business management should additionally support:

- Business objectives
- Strategies
- Revenue targets
- Client management
- Leads
- Opportunities
- Products and services
- Business expenses
- Meeting notes
- Operating procedures
- Internal knowledge
- Business metrics

Allow users to view their entire portfolio of businesses and projects across workspaces.

Do not turn Base into a rigid enterprise management platform.

## 18. Goals, ambitions and life roadmap

Build a system that connects long-term ambitions to everyday actions.

Support a flexible hierarchy:

Life Vision → Long-term Goals → Yearly Goals → Quarterly Goals → Monthly Goals → Projects → Tasks and Habits

Support:

- Quantitative goals
- Qualitative goals
- Target dates
- Baselines
- Target values
- Progress metrics
- Milestones
- Key results
- Linked projects
- Linked habits
- Dependencies
- Goal categories
- Goal reviews
- Personal motivations
- Alternative pathways
- Archived goals

Create a Life Roadmap view that allows users to visualise their ambitions and possible opportunities across multiple years.

Users should be able to plan:

- Career development
- Business creation
- Business acquisitions and exits
- Financial ambitions
- Education
- Personal development
- Skill acquisition
- Lifestyle objectives
- Long-term opportunities

Allow goals to evolve without losing their historical context.

## 19. Habits and routines

Build a comprehensive habit tracker.

Support:

- Daily habits
- Weekly habits
- Custom schedules
- Boolean habits
- Quantitative habits
- Duration-based habits
- Habit targets
- Streaks
- Completion history
- Calendar heatmaps
- Consistency statistics
- Flexible rest days
- Reminders
- Habit categories
- Habit notes
- Paused habits
- Linked goals

Create reusable routines, such as morning routines, evening routines, study routines and weekly reviews.

Interactions should be fast and satisfying, with subtle completion animations.

Avoid excessive gamification.

## 20. Planner, calendar and time management

Create a unified scheduling and planning experience.

Support:

- Daily planning
- Weekly planning
- Monthly calendars
- Yearly overviews
- Time blocking
- Drag-and-drop scheduling
- Recurring events
- All-day events
- Calendar overlays
- Focus timers
- Time tracking
- Estimated workload
- Upcoming deadlines
- Availability visualisation
- Daily shutdown routines

Tasks should be directly schedulable onto the calendar.

Time entries should optionally connect to projects, goals, habits and learning activities.

Support optional external calendar integrations, prioritising Google Calendar, ICS and CalDAV where practical.

Handle time zones, recurrence and daylight-saving changes correctly.

## 21. Journaling and reviews

Create a private journaling and reflection system.

Support:

- Daily entries
- Weekly reflections
- Monthly reviews
- Quarterly reviews
- Yearly reviews
- Free-form journaling
- Gratitude entries
- Mood tracking
- Energy tracking
- Decision journals
- Achievement logs
- Lessons learned
- Personal milestones
- Custom prompts
- Attachments

Reviews should optionally surface relevant information automatically, including completed tasks, project progress, habit consistency, time allocation and goal progress.

This should work without requiring AI.

Provide appropriate privacy controls for sensitive journals.

## 22. Learning, skills and interests

Create a personal learning-management system.

Support:

- Skills
- Interests
- Research topics
- Books
- Courses
- Articles
- Videos
- Podcasts
- Learning objectives
- Reading lists
- Research questions
- Study sessions
- Notes
- Practice activities

Each skill should support:

- Current proficiency
- Target proficiency
- Learning roadmap
- Resources
- Practice activities
- Related projects
- Progress history

Allow users to prioritise skills and interests based on their goals and ambitions.

Create a flexible learning dashboard rather than a traditional school management system.

Consider flashcards and spaced repetition as later extensions.

## 23. Personal and business finances

Create an optional financial tracking module.

Support:

- Income
- Expenses
- Budgets
- Savings goals
- Assets
- Liabilities
- Net worth
- Subscriptions
- Recurring transactions
- Business revenue
- Business expenses
- Project costs
- Financial categories
- Multi-currency support
- Manual transactions
- CSV import

Provide financial summaries, cash flow charts, spending breakdowns, subscription tracking and net worth history.

Use exact decimal-based monetary calculations.

Do not initially attempt to replace professional accounting software or provide banking functionality.

## 24. People, relationships and CRM

Create an optional lightweight contact and relationship-management system.

Support:

- Personal contacts
- Business contacts
- Clients
- Leads
- Organisations
- Collaborators
- Mentors
- Contact notes
- Meeting history
- Follow-up reminders
- Related projects
- Business opportunities
- Custom relationship categories

Use a clean table-based interface inspired by Linear and Attio.

Respect workspace boundaries and personal privacy.

## 25. Files and resources

Create an integrated resource library.

Support:

- Local files
- PDFs
- Images
- Documents
- Bookmarks
- External links
- Code snippets
- Research materials
- Attachments

Provide:

- Drag-and-drop uploads.
- File previews.
- Metadata.
- Tags.
- Relationships.
- Collections.
- Universal search.
- Efficient attachment storage.

Do not unnecessarily duplicate files.

## 26. Universal inbox and capture

Create a universal capture system accessible from anywhere in Base.

Users should be able to instantly capture:

- Tasks
- Notes
- Ideas
- Reminders
- Bookmarks
- Research topics
- Business opportunities
- Journal entries
- Files

Provide a global desktop shortcut that opens a lightweight capture window.

Quick capture should require minimal interaction.

Create an inbox-processing workflow where captured information can be organised, converted, scheduled, linked or archived.

## 27. Universal search and command palette

Build a command palette inspired by Linear and Raycast.

Support:

- Fuzzy search
- Full-text search
- Searching across workspaces
- Entity-type filters
- Recent items
- Favourite items
- Navigation commands
- Creation commands
- Application actions
- Keyboard shortcut discovery
- Context-specific commands

The palette must open immediately and display results progressively.

Search must work entirely offline.

Prepare the architecture for optional semantic search without making it a requirement.

## 28. Insights and analytics

Create a unified analytics system for understanding:

- Time allocation
- Project attention
- Goal progress
- Task completion
- Habit consistency
- Learning activity
- Financial trends
- Workload
- Personal metrics

Support daily, weekly, monthly, quarterly and yearly reporting.

Provide meaningful charts and configurable metrics.

Allow users to compare how they actually spend their time against their intended priorities.

Avoid arbitrary productivity scores and misleading statistics.

## 29. Interconnected functionality

The most important functional advantage of Base should be the relationships between its modules.

Examples:

- Completing tasks updates project progress.
- Completing milestones contributes to goal progress.
- Habits support long-term ambitions.
- Calendar sessions contribute to time allocation.
- Research notes support active projects.
- Learning objectives generate practice tasks.
- Financial transactions relate to businesses.
- Meeting notes generate follow-up actions.
- Journal entries reference meaningful events.
- Business opportunities become projects.
- Weekly reviews aggregate relevant activity.

Implement a consistent relationship engine.

Avoid duplicate records or fragile feature-specific synchronisation logic.

Information should be created once and referenced wherever it is useful.

## 30. Optional artificial intelligence

AI should be an enhancement rather than a dependency.

Potential functionality:

- Workspace question answering
- Document summarisation
- Writing assistance
- Inbox organisation
- Action item extraction
- Planning assistance
- Related knowledge suggestions
- Weekly review generation
- Project progress analysis
- Goal analysis
- Natural language record creation

Support optional bring-your-own-key providers and local models.

Potential integrations:

- Anthropic
- OpenAI
- OpenRouter
- Ollama
- OpenAI-compatible endpoints

Keep AI functionality disabled by default unless explicitly configured.

Base must remain completely useful without AI.

Do not allow AI to silently delete or substantially modify information.

Provide permissions, confirmation workflows and clear visibility into proposed changes.

Do not build an autonomous agent harness within Base.

## 31. Bridge integration

Base and Bridge are separate but complementary products.

Base is the personal and business operating system.

Bridge is the agent operating system.

Prepare Base for future integration with Bridge through:

- A documented API.
- An MCP server.
- Scoped access tokens.
- Workspace permissions.
- Search and retrieval endpoints.
- Structured entity operations.
- Event subscriptions.
- Audit logs.
- User-controlled approval workflows.

Eventually, authorised Bridge agents should be able to assist with research, business management, planning, task creation, reporting and other workflows using Base's structured information.

Do not make Base dependent on Bridge.

## 32. Technical architecture

Base should support both a native-feeling desktop application and a web application through a largely shared codebase.

Prioritise macOS and Linux desktop support, alongside a responsive web experience.

Windows and iOS support can follow.

Recommended starting stack:

- React
- TypeScript
- Vite
- Tauri 2 for desktop
- Tailwind CSS
- Radix UI or equivalent accessible primitives
- TipTap or an equivalent extensible editor
- SQLite for native local storage
- SQLite FTS5 for native full-text search
- Rust for native functionality
- Zustand for carefully scoped client state
- TanStack Query where appropriate
- Motion for React where advanced animations justify it
- TanStack Virtual or an equivalent virtualisation solution
- Vitest
- Playwright

Evaluate these technologies against the actual repository and product requirements before finalising them.

Use a modular monolith initially.

Separate responsibilities into:

- Application shell
- Design system
- Domain modules
- Data persistence
- Search engine
- Relationship engine
- Analytics engine
- Synchronisation engine
- Integration layer
- Platform adapters
- Native services

Keep domain logic independent of platform-specific APIs where practical.

Use platform-specific storage adapters so that the native application can use SQLite while the web application uses an appropriate browser-compatible persistence solution.

Evaluate IndexedDB and SQLite WASM with OPFS for web storage. Document browser compatibility, persistence limitations and recovery implications before selecting an approach.

Do not assume a native SQLite implementation can be directly reused in every browser.

Use shared types, domain logic, validation and UI components wherever practical.

## 33. Local-first and cloud architecture

Base must support fully local workspaces without requiring registration, an internet connection or a paid subscription.

Users should eventually be able to choose between:

- Local workspace.
- Cloud-synchronised workspace.

Implement:

- Reliable local persistence.
- Transactional operations.
- Schema migrations.
- Automatic backups.
- Backup restoration.
- Crash recovery.
- Attachment management.
- Soft deletion.
- Permanent deletion controls.
- Data export.

Design optional cloud synchronisation as a separate capability.

Evaluate Cloudflare infrastructure, Clerk and other appropriate services for future cloud functionality.

Cloud functionality should eventually support:

- Authentication.
- Multi-device synchronisation.
- Conflict resolution.
- Shared workspaces.
- Access permissions.
- Collaborative editing.
- Cross-device attachments.
- Secure transport.

Evaluate CRDTs for collaborative documents where justified.

Do not force a single synchronisation model onto every type of information.

The desktop application may expose an optional local service for authorised external integrations, but it must not require an always-running server for ordinary local use.

Never expose a local API publicly by default.

Do not introduce paid infrastructure without explicit approval.

## 34. Data ownership and portability

Users must own their information.

Support import and export workflows for:

- Notion exports
- Obsidian vaults
- Markdown
- CSV
- JSON
- ICS
- Base workspace backups

Preserve attachments, metadata and relationships wherever practical.

Generate migration reports for information that could not be imported.

Avoid proprietary formats that unnecessarily lock users into Base.

Provide reliable export and restoration workflows before treating Base as ready for important personal or business information.

## 35. Security and privacy

Implement:

- Secure credential storage.
- Input validation.
- Safe file handling.
- Parameterised queries.
- Restricted native permissions.
- Protection against unsafe scripts and HTML.
- Workspace access controls.
- Reliable migrations.
- Recovery mechanisms.
- Audit logs where appropriate.
- Integration permissions.

Do not expose credentials through frontend code, logs or committed configuration files.

Do not send user content, analytics or telemetry to external services by default.

Never claim encryption or security guarantees that have not been implemented and verified.

## 36. Accessibility

Maintain accessibility across the entire application.

Support:

- Keyboard navigation.
- Visible focus indicators.
- Appropriate semantic elements.
- Screen-reader labels.
- Accessible menus and dialogs.
- Sufficient text contrast.
- Reduced-motion settings.
- Adjustable interface density.
- Adjustable text size.

Animations, visual effects and compact layouts must not prevent users from interacting with the application effectively.

Target WCAG 2.2 AA where applicable.

## 37. Implementation roadmap

Do not attempt to build every feature simultaneously.

### Phase 0 — Research, planning and architecture

- Inspect the existing repository.
- Preserve the previous implementation.
- Study Linear, Craft and Notion's actual interfaces using available reference screenshots or browser access.
- Document which specific design patterns Base will adopt.
- Establish the architecture.
- Design the data model.
- Define the design system.
- Define animation standards.
- Define performance targets.
- Establish the implementation roadmap.

If reference applications cannot be accessed, document that limitation and use available screenshots rather than claiming they were inspected.

### Phase 1 — UI and application foundation

- Desktop shell.
- Web application shell.
- Design tokens.
- Themes.
- Typography.
- Sidebar.
- Navigation.
- Tabs.
- Split views.
- Contextual inspector.
- Menus.
- Dialogs.
- Command palette foundation.
- Animation system.
- Workspace switching.
- Settings.
- Local persistence foundation.

The application must already feel visually polished and responsive at the end of this phase.

### Phase 2 — Documents and knowledge

- Pages.
- Block editor.
- Collections.
- Tags.
- Backlinks.
- Relationships.
- Search.
- Inbox.
- Quick capture.
- Knowledge management.

### Phase 3 — Productivity

- Tasks.
- Projects.
- Planner.
- Calendar.
- Time tracking.
- Recurring tasks.
- Milestones.
- Home dashboard.

### Phase 4 — Personal operating system

- Goals.
- Ambitions.
- Habits.
- Routines.
- Journaling.
- Reviews.
- Life roadmap.

### Phase 5 — Custom databases

- Custom properties.
- Collection views.
- Filtering.
- Sorting.
- Relationships.
- Rollups.
- Formulas.
- Templates.

### Phase 6 — Additional modules

- Learning.
- Skills.
- Interests.
- Finances.
- People.
- CRM.
- Files.
- Analytics.

### Phase 7 — Connectivity

- Import and export.
- External integrations.
- Optional cloud synchronisation.
- Bridge integration.
- MCP server.
- Optional AI.
- Multi-device support.

### Phase 8 — Refinement

- Performance profiling.
- Animation refinement.
- Accessibility testing.
- Security review.
- Large-workspace testing.
- Recovery testing.
- Visual consistency review.
- Packaging.
- Distribution.
- Documentation.

### Phase 9 — Future expansion

- Mobile applications.
- Shared workspaces.
- Collaboration.
- Public API.
- Plugin ecosystem.
- Advanced automation.
- Optional commercial cloud services.

## 38. Testing and quality assurance

Create automated tests for critical functionality.

Include:

- Unit tests.
- Integration tests.
- End-to-end tests.
- Database migration tests.
- Import and export tests.
- Backup and recovery tests.
- Permission tests.
- Offline functionality tests.
- Large-workspace performance tests.
- Keyboard navigation tests.
- Visual regression tests.
- Animation and interaction tests where practical.

Use Playwright or appropriate platform-specific automation to inspect the running application.

Test both light and dark modes.

Test multiple window sizes and supported platforms.

Inspect actual rendered screenshots rather than assuming that successfully compiled code means the interface looks good.

Compare implemented screens against the established Linear, Craft and Notion design references.

Fix visual inconsistencies, awkward spacing, animation stutter and poor interaction design before marking a module complete.

## 39. Documentation and development workflow

Create and maintain:

- `CLAUDE.md`
- `docs/PRODUCT.md`
- `docs/ARCHITECTURE.md`
- `docs/DATA_MODEL.md`
- `docs/DESIGN_SYSTEM.md`
- `docs/UI_REFERENCES.md`
- `docs/MOTION.md`
- `docs/PERFORMANCE.md`
- `docs/ROADMAP.md`
- `docs/DECISIONS.md`
- `docs/PROGRESS.md`
- `docs/SECURITY.md`
- `docs/TESTING.md`

The documentation should serve as persistent context for future Claude Code sessions.

Keep `CLAUDE.md` concise and link to relevant detailed documentation instead of repeatedly loading the entire product specification.

Use specialised subagents for independent work when available and beneficial.

Potential subagent responsibilities:

- UI and UX design
- Architecture
- Frontend implementation
- Backend and database implementation
- Performance analysis
- Accessibility
- Security
- Testing

Avoid conflicting changes and duplicated work.

For every milestone:

1. Establish acceptance criteria.
2. Implement the smallest complete solution.
3. Run relevant tests.
4. Inspect the actual rendered interface.
5. Measure performance.
6. Identify usability issues.
7. Fix discovered problems.
8. Update documentation.
9. Record remaining limitations.
10. Create a meaningful version-control checkpoint.

Do not mark features as complete when they are only visual mockups.

Do not waste tokens repeatedly rewriting established documentation or rereading irrelevant parts of the repository.

## 40. Definition of done

A feature is complete only when:

- It functions correctly.
- Its information persists reliably.
- It integrates with the relevant Base modules.
- It follows the shared design system.
- It works in light and dark modes.
- Its interactions are intuitive.
- Its animations are smooth and appropriate.
- It remains responsive under realistic workloads.
- Its important error states are handled.
- It supports appropriate keyboard interactions.
- Its critical functionality is tested.
- Its limitations are documented.

A feature that technically works but feels slow, awkward or visually inconsistent is not finished.

## 41. Initial instructions

Begin by inspecting the existing repository and preparing a safe rebuild strategy.

Produce:

1. An assessment of the existing implementation.
2. A final product architecture.
3. A recommended technology stack.
4. A detailed data model.
5. A visual design specification.
6. A UI reference breakdown for Linear, Craft and Notion.
7. An animation and interaction specification.
8. A performance benchmarking strategy.
9. A phased implementation roadmap.
10. Acceptance criteria for the first functional release.

Then begin implementing the application foundation.

Prioritise creating a genuinely polished and responsive application shell before building the full collection of modules.

Do not ask for approval for ordinary, reversible implementation decisions. Make sensible engineering decisions and document them.

Request approval before irreversible destructive operations, significant departures from the product vision or unexpected paid infrastructure usage.

The final objective is to create an application that:

- Looks as refined as Linear.
- Feels as polished as Craft.
- Is as flexible as Notion.
- Supports interconnected knowledge like Obsidian.
- Feels as responsive as a well-designed native desktop application.
- Becomes the central operating system for managing my personal and professional life.

Base should not simply be functional.

It should be an application that I actively enjoy opening and using every single day.