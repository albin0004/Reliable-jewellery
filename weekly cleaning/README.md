# Tidy — Weekly Cleaning Rotation | Hosting package

This is the exact application source from deployed version 2 (commit 4c93fb225554210cb08137da9ff0c0e53217a16e), including the compact dashboard, automatic duty completion, leave exceptions, rotation and tally. No changes were made to the application source.

## Requirements
- Any static web host with HTTPS, or a web server hosting HTML, CSS and JavaScript.
- A modern web browser with JavaScript and localStorage enabled.
- No npm install, build command, database, server-side runtime, or API key is required.

## Upload to ordinary web hosting (cPanel / Hostinger / Apache / Nginx)
1. Extract this ZIP.
2. Open the dist folder.
3. Upload all four files inside dist (not the entire project folder) to your site's document root, often named public_html, www or htdocs. To host under a subfolder, upload the four files together to that folder.
4. Confirm index.html is the default document. Open your site's domain in the browser.
5. Enable HTTPS on the hosting provider. If the data is private, also configure access protection before making the site available.

## Netlify
For manual deployment, upload the dist folder via the site's deploy interface. For Git-based deployment, commit this extracted project to a repository and select it in Netlify. The included netlify.toml sets dist as the publish directory. Leave the build command blank.

## Vercel
Import this extracted project from a Git repository and choose the Other framework preset. The included vercel.json sets dist as the output directory with no build or dependency installation command.

## Cloudflare Pages
Use direct static asset upload with the dist folder (or a ZIP containing its contents). For Git integration, use no framework preset, leave the build command blank, and set the output directory to dist.

## Local preview
From this folder, if Python 3 is installed:
    python -m http.server 8000 --directory dist
On Windows you can also use:
    py -3 -m http.server 8000 --directory dist
Open http://localhost:8000 and press Ctrl+C to stop the server.

## Project files
- dist/index.html: page structure and responsive styles.
- dist/app.js: dashboard, schedule, leave, settings, tally and data storage.
- dist/rotation.js: dates, initial employees, areas and scheduling logic.
- dist/art.js: built-in illustrations.
- netlify.toml and vercel.json: optional hosting configurations.
- README.md: hosting and operation guide.

## Data, privacy and access
The original app uses browser localStorage (key: tidy1) on the current URL and browser profile. A newly hosted origin starts with the January 2, 2027 default roster and leave entries. This export contains source and default data, not changes from your private browser. Duties are counted automatically on their scheduled Saturday using Asia/Kolkata dates.

No shared database, server-side backup, multi-user/admin authentication, or access control is included. A normal static deployment is public unless you separately configure access protection. Anyone who can open it can change their own browser's data; changes are not shared across staff devices. Do not treat it as a centrally managed staff system without adding a shared database and proper authentication. Clearing browser data removes local edits. Keep the same browser profile and origin for normal use.

Within the Reliable Jewellery repository, `dist/index.html` is protected by the suite's Firebase Auth Shield (`../../firebase-config.js` and `../../auth-shield.js`) and uses safe DOM rendering with strict input and `localStorage` validation. Standalone deployments of `dist/` outside this repository still require hosting-level access protection.

## Quick check after deployment
- January 2: Nirmal (Kitchen Area & Windows), Shankar (Handrail, Basin & Sink), Athira (Washing Area), Belram (Carpet & Furniture).
- January 9: Rubak, Jangu, Sagar and Surya.
- Rohith is on open-ended leave; Rubak begins open-ended leave on January 16.
- No manual completion button; leave is the exception workflow.
