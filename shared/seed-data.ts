// The data of the seed. The seed, the unit tests and the specs read it

export const FOLDERS = [
    { key: 'projects', name: 'Projects', parent: null },
    { key: 'shared-docs', name: 'Shared Documents', parent: null },
    { key: 'personal', name: 'Personal', parent: null },
    { key: 'archive', name: 'Archive', parent: null },
    { key: 'q1-planning', name: 'Q1 Planning', parent: 'projects' },
    { key: 'marketing', name: 'Marketing', parent: 'projects' },
    { key: 'engineering', name: 'Engineering', parent: 'projects' },
    { key: 'api-docs', name: 'API Documentation', parent: 'engineering' },
] as const

/** The folder that `collaborator@tinycld.org` can edit, with each file in it. */
export const SHARED_FOLDER = { key: 'design-reviews', name: 'Design Reviews' } as const

export const STARRED_FOLDERS = ['projects', 'engineering'] as const

type FolderKey = (typeof FOLDERS)[number]['key'] | typeof SHARED_FOLDER.key

export interface SeedFile {
    name: string
    folder: FolderKey | null
    /** A file of `seed-assets/`. A file without one has no bytes, and its size is 0. */
    asset?: string
    /** `collaborator@tinycld.org` can edit this file. */
    shared: boolean
    starred: boolean
    description: string
}

interface Extra {
    asset?: string
    shared?: boolean
    starred?: boolean
    description?: string
}

const inFolder =
    (folder: FolderKey | null) =>
    (name: string, extra: Extra = {}): SeedFile => ({
        name,
        folder,
        shared: false,
        starred: false,
        description: '',
        ...extra,
    })

const root = inFolder(null)
const planning = inFolder('q1-planning')
const marketing = inFolder('marketing')
const engineering = inFolder('engineering')
const apiDocs = inFolder('api-docs')
const sharedDocs = inFolder('shared-docs')
const personal = inFolder('personal')
const archive = inFolder('archive')
const reviews = inFolder(SHARED_FOLDER.key)

const shared = true
const starred = true

/** The one item in the trash. */
export const TRASHED = { name: 'Draft Agenda.txt', trashed: '-2d' } as const

/** The document that has one version. */
export const VERSIONED = {
    name: 'Sample Document.docx',
    label: 'First draft',
    made: '-3d',
} as const

export const LINKED = 'Funny Jokes.pdf'

export const FILES: readonly SeedFile[] = [
    root('Hippo.jpg', { asset: 'hippo.jpg', shared, starred, description: 'A friendly hippo' }),
    root('Mountains.jpg', {
        asset: 'mountains.jpg',
        shared,
        description: 'Scenic mountain photo',
    }),
    root('Fish.png', { asset: 'fish.png' }),
    root(LINKED, {
        asset: 'funny-jokes.pdf',
        shared,
        starred,
        description: 'A collection of jokes',
    }),
    root(VERSIONED.name, { asset: 'sample.docx' }),
    root('Sample Spreadsheet.xlsx', { asset: 'sample.xlsx' }),
    root('Sample Presentation.pptx', { asset: 'sample.pptx' }),
    root('Welcome.pdf', { starred, description: 'Getting started guide' }),
    root('Meeting Notes - All Hands.docx', { shared }),
    root('Vacation Plans 2026.docx'),
    root('Recipes.md', { starred, description: 'Family recipes' }),
    root('Reading List.md'),
    root('Grocery List.txt'),
    root('Passwords (DO NOT SHARE).txt'),
    root('Annual Report 2025.pdf', { shared }),
    root('Investor Pitch.pptx', { shared, starred }),
    root('Sales Forecast.xlsx', { shared }),
    root('Customer Feedback.xlsx', { shared }),
    root('Mockup - Landing Page.png'),
    root('Mockup - Dashboard v2.png', { shared }),
    root('Wireframe.svg'),
    root('Logo Final.svg', { shared }),
    root('Conference Talk.pptx', { shared }),
    root('Speaker Notes.docx'),
    root('Demo Recording.mp4', { shared }),
    root('Office Tour.mov'),
    root('Team Photo - Summer Offsite.jpg', { shared, starred }),
    root('Whiteboard Snapshot.jpg'),
    root('Coffee Counter.gif'),
    root('Old Backup.zip'),
    root('Source Code Snapshot.tar.gz'),
    root('Database Dump.sql'),
    root('Deployment Notes.md', { shared }),
    root('Server Configuration.json'),
    root('API Tokens (rotate quarterly).json'),
    root('index.html'),
    root('styles.css'),
    root('analytics.js'),
    root('Podcast Episode 42.mp3'),
    root('Voice Memo - Brainstorm.mp3'),
    root('Soundtrack Idea.wav'),
    root('Keynote Audio.flac'),
    root('Business Cards.pdf', { shared }),
    root('NDA Template.pdf', { shared }),
    root('Vendor Quote - Acme.pdf', { shared }),
    root('Receipt - October.pdf'),
    root('Lease Agreement.pdf'),
    root('Headshots.zip', { shared }),
    root('Brand Assets.zip', { shared }),
    root('OKRs Q2.docx', { shared, starred }),
    root('1:1 Notes - Manager.docx'),
    root('Performance Review (Self).docx'),
    root('Hiring Plan.xlsx', { shared }),
    root('Interview Loop - Engineering.docx', { shared }),
    root('Offer Letter Template.docx', { shared }),
    root('Expense Report.csv'),
    root('Mileage Log.csv'),
    root('Inventory Count.csv', { shared }),
    root('Customer List Export.csv'),
    root('Holiday Schedule.txt', { shared }),
    root('TODO.txt'),
    root('README.md'),
    root('CHANGELOG.md'),
    root('LICENSE.txt'),
    root(TRASHED.name),
    planning('Product Roadmap 2026.docx', {
        asset: 'sample.docx',
        shared,
        starred,
        description: 'Full product roadmap for 2026',
    }),
    planning('Q1 Budget.xlsx', {
        // Small: a start of a test server makes the preview of each file, and that of `sample.xlsx` takes a second
        asset: 'tiny.xlsx',
        shared,
        description: 'Quarterly budget breakdown',
    }),
    planning('Strategy Deck.pptx', { asset: 'sample.pptx', shared }),
    marketing('Brand Guidelines.pdf', {
        asset: 'funny-jokes.pdf',
        shared,
        description: 'Official brand guide v3',
    }),
    marketing('Logo Variants.png', { asset: 'fish.png' }),
    marketing('Social Media Plan.docx', {
        asset: 'sample.docx',
        shared,
        description: 'Q2 social media strategy',
    }),
    engineering('Architecture Overview.docx', {
        asset: 'sample.docx',
        shared,
        description: 'System architecture and design decisions',
    }),
    engineering('System Diagram.png', { asset: 'fish.png', starred }),
    apiDocs('API v2 Reference.pdf', {
        asset: 'funny-jokes.pdf',
        shared,
        description: 'Complete API v2 documentation',
    }),
    apiDocs('API Usage Metrics.xlsx', { asset: 'tiny.xlsx', shared }),
    sharedDocs('Team Meeting Notes.docx', {
        asset: 'sample.docx',
        shared,
        description: 'Weekly meeting notes',
    }),
    sharedDocs('Team Roster.xlsx', { asset: 'tiny.xlsx', shared }),
    sharedDocs('Onboarding Slides.pptx', {
        asset: 'sample.pptx',
        shared,
        starred,
        description: 'New hire onboarding deck',
    }),
    personal('Resume 2026.docx', { asset: 'sample.docx' }),
    personal('Profile Photo.jpg', { asset: 'mountains.jpg' }),
    personal('Tax Documents 2025.pdf', { asset: 'funny-jokes.pdf' }),
    archive('Client Proposal (Old).docx', { asset: 'sample.docx' }),
    archive('2025 Financials.xlsx', {
        asset: 'tiny.xlsx',
        shared,
        description: 'Annual financial summary',
    }),
    reviews('Homepage Review.pdf', { asset: 'funny-jokes.pdf' }),
    reviews('Color Study.png', { asset: 'fish.png' }),
]

/** The names of the items that `collaborator@tinycld.org` reads. */
export const sharedNames = (): string[] => [
    SHARED_FOLDER.name,
    ...FILES.filter(file => file.shared || file.folder === SHARED_FOLDER.key).map(
        file => file.name
    ),
]

const TYPES: Record<string, string> = {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    pdf: 'application/pdf',
    txt: 'text/plain',
    md: 'text/plain',
    csv: 'text/csv',
    json: 'application/json',
    sql: 'application/sql',
    html: 'text/html',
    css: 'text/css',
    js: 'text/javascript',
    zip: 'application/zip',
    gz: 'application/gzip',
    png: 'image/png',
    jpg: 'image/jpeg',
    gif: 'image/gif',
    svg: 'image/svg+xml',
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    flac: 'audio/flac',
}

export const mimeForName = (name: string): string =>
    TYPES[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream'
