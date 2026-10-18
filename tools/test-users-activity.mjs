import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

console.log('--- Testing Users Section "What they did" Implementation ---');

// 1. Check dolphinadmin.html
const adminHtml = fs.readFileSync(path.join(root, 'dolphinadmin.html'), 'utf8');
const sortMatch = adminHtml.includes('value="actions">Most actions logged');
console.log('✓ Sort by "Most actions logged" in dolphinadmin.html:', sortMatch ? 'FOUND' : 'MISSING');

// 2. Check supabase/schema.sql
const schemaSql = fs.readFileSync(path.join(root, 'supabase/schema.sql'), 'utf8');
const schemaMatch = schemaSql.includes('alter table public.users') &&
                    schemaSql.includes('add column if not exists activities jsonb');
console.log('✓ Activities column in supabase/schema.sql:', schemaMatch ? 'FOUND' : 'MISSING');

// 3. Check js/backend.js
const backendJs = fs.readFileSync(path.join(root, 'js/backend.js'), 'utf8');
const backendMatch = backendJs.includes('activities: Array.isArray(user.activities)') &&
                     backendJs.includes('uHit.activities');
console.log('✓ User activity mirroring in js/backend.js:', backendMatch ? 'FOUND' : 'MISSING');

// 4. Check js/admin.js
const adminJs = fs.readFileSync(path.join(root, 'js/admin.js'), 'utf8');
const userActivitiesMatch = adminJs.includes('function userActivities(user)');
console.log('✓ userActivities(user) in js/admin.js:', userActivitiesMatch ? 'FOUND' : 'MISSING');

const userRowMatch = adminJs.includes('data-user-activity') &&
                     adminJs.includes("What they did (' + actCount + ')");
console.log('✓ "What they did" button in userRow:', userRowMatch ? 'FOUND' : 'MISSING');

const userModalMatch = adminJs.includes('What they did — Activity history') &&
                       adminJs.includes('Open full activity trail');
console.log('✓ "What they did" in userModalBody:', userModalMatch ? 'FOUND' : 'MISSING');

const modalHandlersMatch = adminJs.includes('function openUserActivityModal(userId)') &&
                           adminJs.includes('function buildUserVisitRecord(user)') &&
                           adminJs.includes('visitModal.userId');
console.log('✓ openUserActivityModal & buildUserVisitRecord in js/admin.js:', modalHandlersMatch ? 'FOUND' : 'MISSING');

const clickDelegateMatch = adminJs.includes("e.target.closest('[data-user-activity]')");
console.log('✓ Click event delegation for data-user-activity:', clickDelegateMatch ? 'FOUND' : 'MISSING');

if (sortMatch && schemaMatch && backendMatch && userActivitiesMatch && userRowMatch && userModalMatch && modalHandlersMatch && clickDelegateMatch) {
  console.log('\n>>> ALL USERS ACTIVITY VERIFICATION CHECKS PASSED! <<<');
} else {
  console.error('\n>>> SOME CHECKS FAILED! <<<');
  process.exit(1);
}
