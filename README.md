# El Mokh

Your own second brain, on your own server, with your own AI.

Tell Mokh what you spend, who owes you, what to remember and when to remind you, in the words you'd text a friend. He files it, reminds your phone, and answers questions from what you saved.

- **Money, debts, budgets**, in your currency
- **Reminders** as real phone notifications
- **Memory**: where the passport is, birthdays, sizes
- **Habits and trackers** you invent by asking
- **Talk**: ask "how much did I spend on coffee this month?" and get the real sum, counted by the server, not guessed by the AI
- **Photos**: show him a contract, a letter or a food label. He says what matters and quotes the printed words. Nothing is saved until you tap
- **Plans**: ask "can I go away from 12 to 15 February?" and he checks it against what you told him
- Works in any language your AI speaks, with extra care for Tunisian Darija, French and English

It is one person's app: the first account owns the copy. It installs on your phone from the browser, with no app store.

## Install it

You need a small server, a domain and your own AI. **[INSTALL.md](INSTALL.md)** goes through every step.

## What happens to your data

- It lives in a database on your server. What you type, your notes, reminders and facts are encrypted in it.
- When Mokh reads or answers, the text he needs goes to the AI you connected. Nothing goes to the people who made El Mokh.
- A photo goes to that AI too, and isn't kept on your server.
- Internet search is off until you turn it on, and Anthropic charges a little extra for it. Then only search words go out, not your records.
- Notifications travel through Apple's, Google's or Mozilla's push service, encrypted so that only your phone can read them.
- Optional, off until you add a key: Groq (turns your voice into text) and Azure (a Tunisian voice).

## Not in this version

Mokh can't write new features for himself here. That part needs a much bigger and more locked-down server setup, so he won't offer it.

## Work on the code

```
npm install
npm run setup     # writes web/.env.local with fresh keys
npm run dev       # http://127.0.0.1:3000/app, with a small built-in database
```

Licence: [AGPL-3.0](LICENSE). Built with: [THIRD-PARTY.md](THIRD-PARTY.md).
