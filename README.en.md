# Lookout

[Türkçe](README.md) · **English**

A Claude Code plugin that finds problems before your users report them. Run it at the start of the working day. One command walks through every screen of your web app and reads the backend logs, lists what is broken in order of importance, and then fixes the items you pick together with you, in both the UI and the backend code.

```
/lookout:check
```

Reports and messages are in Turkish.

## What it catches

**Appearance:** table headers that drift, disappear or get covered while scrolling, headers out of line with their columns, horizontal overflow, clipped or unreadable text, buttons that cannot be clicked, raw values such as `undefined` and `Invalid Date`, untranslated text keys.

**Details:** opens the popups and drawers on every screen, whether the button says Detail, Edit or New. It also clicks icons, cards, rows, record numbers in cells, accordions and ⋮ menus, then the details inside each window it opened, and so on until nothing new is left. An error at the bottom is reported with its path, such as `Detay › Kalemler › Geçmiş`. A detail button that opens nothing is reported too.

**Data:** an audit log that comes back empty, a table that stays empty although the API returned rows, a screen that had data yesterday and has none today.

**Speed:** slow screens, slow or unanswered API calls, loading indicators that never go away, the same request sent over and over.

**Consistency:** screens whose buttons, tables or date format differ from the rest.

**Design:** needless gaps in the middle of the content, form fields that are out of line or differ in size, forms squeezed into a narrow column or stretched across the screen. Claude also looks at the screenshots and writes concrete layout suggestions. For a detailed review of one screen, run `/lookout:check tasarım /path/of/screen`.

**Logs:** timeouts, deadlocks, exhausted connection pools, out of memory errors, 5xx responses, slow queries. Repeated errors are collected in one line and linked to the screen they affect.

Each finding is marked as new, continuing or fixed. Broken and slow screens are visited a second time, which separates a momentary hiccup from a lasting problem.

## Requirements

Node 22 or later, and Chrome or Edge. No other packages are installed.

## Installation

**1. First person on the project.** Opens Claude Code in the project folder and types, in order:

```
/plugin marketplace add ridvanc/lookout
/plugin install lookout@lookout
/lookout:setup
```

`/lookout:setup` finds the screens, the login method and the logs, writes them to the `.lookout/` folder and runs the first scan. It also adds the setting that offers the plugin to the team to `.claude/settings.json`. Both are committed.

Setup runs in parts of 100 screens, and each part gives its own report. Type `/lookout:setup devam` for the next part. If you don't, the daily `/lookout:check` still covers 100 more screens each morning. Until setup is complete the morning check can take up to 20 minutes; after that, the time spent on details drops to 3 minutes.

**2. Other developers.** Pull the repository and open the project in Claude Code, accept the offer to install the plugin, then type `/lookout:check`. If no offer appears, type the first two commands above. They do not run setup again. Each developer writes their login once to their own `~/.lookout/giris.json`. If the backend repository is in a different folder, they write its path to `.lookout/ayar.yerel.json`, which is not committed.

**Login.** The first run creates `~/.lookout/giris.json`. Fill in your user name and password once, and lookout signs in by itself when the session expires:

```json
{ "test.sirket.local": { "user": "", "pass": "" } }
```

If you leave it empty, a browser window opens and you sign in yourself.

**3. Other projects.** The plugin is installed once per computer. In each project, only `/lookout:setup` is needed.

**What happens each day.** The first `/lookout:check` of the day opens every screen, because a screen that was fine yesterday may be broken today. The time is limited by `budgetMinutes`; screens that do not fit go first the next day. Run it again on the same day and it only looks at screens with open problems, priority screens and screens not yet seen that day. To go through everything again, type `/lookout:check hepsine baştan bak`.

**Missed problems.** When a user or a manager notices something before you do, type `/lookout:check kaçan <problem>`. Claude finds out why it was missed and writes it to the settings if the scan can measure it, or to the list in `.lookout/sorular.md`, which it asks about every day. If the project uses [sensei](https://github.com/ridvanc/sensei), both share one list.

The daily scan finds screens added later, checks them and adds them to the list. In projects that use React Router it also finds screens that are not in the menu.

The team setting added by setup:

```json
{
  "extraKnownMarketplaces": {
    "lookout": {
      "source": { "source": "github", "repo": "ridvanc/lookout" },
      "autoUpdate": true
    }
  },
  "enabledPlugins": { "lookout@lookout": true }
}
```

`plugin.json` has no version number on purpose: every commit counts as a new version.

## Safety

- The scan opens screens and tabs. If it cannot learn the address of a detail screen from a link, it clicks the first row of the list. To find popups it clicks buttons, icons, cards, rows and menus, but never those whose name or icon says save, delete, approve or send. It looks at the form behind Edit and New, then closes it without saving. It saves no files to your computer.
- PUT, PATCH and DELETE requests are blocked before they leave the browser. POST is not blocked while a screen loads, because many systems use it for searching. After a click on a button whose purpose is not clear from its name, a POST is also blocked unless its address looks like a read; the blocked addresses are listed in the report.
- This relies on names, so it is not a guarantee. Run it against a test environment. With `env` set to `prod`, only buttons named like detail, view or inspect are clicked.
- The login and the session are kept under `~/.lookout/`, outside the project and readable only by you. The password in `giris.json` is plain text: use a test user, not a password you use elsewhere. It is never written to reports or output, and is used only on the login page of the server named next to it.
- Passwords, tokens, national ID numbers, IBANs, card numbers, phone numbers and e-mail addresses are masked in log samples. Screenshots are not masked.
- Log commands are run from `.lookout/ayar.json`. Review changes to that file as you would review code.

## Development

`plugins/lookout` is the plugin itself. `test/ornek-uygulama` is a sample system with 210 screens, some of them broken on purpose. When you add a rule, first add a broken screen and a correct look-alike to the sample app.

```bash
node --test "test/*.test.mjs"
```
