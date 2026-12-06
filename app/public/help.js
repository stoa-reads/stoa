// Help and privacy, at /help: the everyday questions, and plainly what Stoa keeps about you.
// Open to everyone, signed in or not, so a member can find it before they join or after they leave.

import { doorHeld, verbD } from './door-hold.js';
import { myShelf, shelfPath } from './shelf-name.js';
import { h } from './ui.js';
import { appName, labels } from './brand.js';

const q = (question, ...answer) => h('details', { class: 'faq' }, h('summary', {}, question), ...answer);
const p = (...children) => h('p', {}, ...children);
const link = (href, text) => h('a', { href, 'data-link': true }, text);

export function helpPage(session, { render, config }) {
  const label = labels();
  const signedIn = Boolean(session);
  // A function, because one element can only sit in one place on the page.
  const settings = () => (signedIn ? link('/settings', 'Settings') : 'Settings');

  const faqs = [
    h('h2', { id: 'account' }, 'Your account'),
    q(
      'How do I sign out?',
      p('Tap your photo at the top of any page and choose ', h('strong', {}, 'Sign out'), '.'),
      p(
        'To sign out a phone or computer you’re not holding, open ',
        settings(),
        ' and look under “Where you’re signed in”. A device signs out on its own after 90 days away.',
      ),
    ),
    q(
      'How do I sign in on a new phone or computer?',
      config.email ? p('On the sign-in page, enter your email and we’ll send a link that works once, for an hour.') : null,
      p(
        'Or, on a device where you’re already signed in, open ',
        settings(),
        ' and choose ',
        h('strong', {}, 'Sign in on another device'),
        '. Type the code it shows on the new device. It works once, for 10 minutes.',
      ),
      config.site ? null : p('Or ask an organizer: they can copy a sign-in link for you from your page in the member list.'),
    ),
    q(
      'Can I put Stoa on my phone’s home screen?',
      p(
        'Yes. On an iPhone or iPad, open Stoa in Safari, tap Share, then Add to Home Screen. On Android, open the browser menu and choose Install app or Add to Home screen. Stoa then opens full screen, like any other app.',
      ),
      p(
        'Install it while you’re signed in and you stay signed in. If the installed app ever asks you to sign in, use your password or Google, or type the code from your sign-in email: tapping the link itself opens your browser, not the app.',
      ),
    ),
    config.providers?.length
      ? q(
          `Can I sign in with ${config.providers.map((x) => ({ google: 'Google', github: 'GitHub' })[x] || x).join(' or ')}?`,
          p(
            'Yes, once you’ve joined. Open ',
            settings(),
            ' and connect the account under “Sign in with”. After that, the sign-in page has a button for it, with no email or code needed.',
          ),
        )
      : null,
    q(
      'Is there a password?',
      p(
        'Only if you want one. You join with the club’s invite link and can always sign back in with a one-time link or code. To also sign in with a password, set one in Settings.',
      ),
    ),
    q(
      'How do I change my name, photo or email?',
      p(
        'Your name, photo and bio are on ',
        signedIn ? link(doorHeld() ? '/me' : '/me/edit', 'your profile') : 'your profile',
        '.',
      ),
      p(
        'Your email is in ',
        settings(),
        '.',
        config.email ? ' We send a link to the new address, and it takes over once you open it.' : '',
      ),
    ),
    config.email
      ? q(
          'How do I get fewer emails?',
          p(
            'Every club email ends with a link that stops that kind of email, no sign-in needed. Or open ',
            settings(),
            ' and choose what you get: gathering dates and reminders, a nudge to RSVP, announcements, and new votes. Or switch them all off.',
          ),
          p('Sign-in links and email confirmations still come, because you asked for them.'),
        )
      : null,
    q(
      'How do I leave the club?',
      p(
        'Open ',
        settings(),
        ' and choose ',
        h('strong', {}, 'Leave the club'),
        '. Your reviews and posts stay with the club. To come back, open the club’s invite link again, or join from Explore if the club is public.',
      ),
      p('The last organizer has to make someone else an organizer before leaving.'),
    ),

    h('h2', { id: 'club' }, 'Using the club'),
    q(
      `How do we pick a date for a gathering?`,
      p(
        'The organizer suggests a few dates and Stoa makes a poll on ',
        h('a', { href: 'https://venn.day' }, 'Venn'),
        '. Tap “Pick your dates”, mark what works, and you’re done. Venn doesn’t need an account. Once the organizer sets the date, you can RSVP here.',
      ),
    ),
    q(
      'Can I put gatherings in my calendar?',
      p(
        `Once a gathering’s date is set, its page has an “Add to my calendar” link. On the ${label.gatherings} page you can also subscribe to the club’s calendar, so new dates show up on their own.`,
      ),
      p(`Calendar link stopped updating? Copy your own from ${label.gatherings}.`),
    ),
    q(
      'I can’t make it to a gathering. Can I still take part?',
      p(
        `Yes. Say “Can’t go” on the gathering, then pin a note under Notes for the gathering: answer one of the host’s questions or share your own idea. Notes from members who are away are marked, the host marks each one when it’s brought up, and you’ll see that it was. After the night, the book’s page keeps every note.`,
      ),
    ),
    q(
      'How does ranking our reads work?',
      p(
        'On Rank our reads, place each book the club has read by tapping which of two stayed with you more, and add a line on why if you like. Every list stays sealed, even from organizers, until an organizer reveals the club ranking. Then everyone sees the top three, the full order, and each person’s list and reasons. Untick “Show my name” to appear as “a member”.',
      ),
    ),
    q(
      'How are votes counted?',
      p(
        'Rank the books you’d like to read. With five books, your first choice gets 5 points, your second 4, and so on. Books you leave unranked share your leftover points, so every ballot counts the same. The most points wins, and an organizer breaks a tie.',
      ),
    ),
    q(
      'Who can see my reviews and posts?',
      p('Only members of this club, once they’re signed in. Nothing is public and nothing is shared with other clubs.'),
      p('Tick “Contains spoilers” on your review to hide it until someone taps to read it.'),
    ),
    q(
      `What is “${myShelf()}”?`,
      p(
        'Your own shelf, with or without a club: a list of what you want to read next, in your order, what you’re reading now, and a log of what you’ve read with a rating and as much as you want to write. Find it under ',
        h('a', { href: shelfPath(), 'data-link': true }, myShelf()),
        '. It follows you into every club you join.',
      ),
      p(
        'It’s private unless you choose Public. A public page shows your name, photo, bio and those books with what you wrote, to anyone with the link. Never your email or your clubs. Switch back to Only you at any time.',
      ),
    ),
    q(
      'Where do the book picks come from?',
      p(
        'People choose them, not an algorithm, and everyone sees the same shelves. Each book has a line on why it’s worth reading. Browse them all under ',
        h('a', { href: '/discover', 'data-link': true }, 'Find a book'),
        '. Stoa doesn’t track what you look at.',
      ),
      p(
        'Coming from Goodreads or The StoryGraph? ',
        h('a', { href: '/me/import', 'data-link': true }, 'Bring your books'),
        ' from their export file, with your ratings, reviews and dates.',
      ),
    ),
    q(
      'What can organizers do?',
      p(
        'Organizers plan gatherings, open and close votes, post announcements, change the club’s name and look, make a new invite link, and make other members organizers or remove them. A club can have as many organizers as it likes.',
      ),
    ),

    h('h2', { id: 'privacy' }, 'Privacy'),
    q(
      'What does Stoa keep about me?',
      p(
        'What you give it: your name, email, photo, bio, what you’re reading, and the reviews, posts, RSVPs and votes you make. For your device list it keeps the kind of browser you signed in with (such as “Safari on iPhone”) and when you were last here.',
      ),
      config.providers?.length
        ? p(
            'If you connect Google or GitHub, Stoa keeps that account’s id so it can recognise you. It never gets a password or keeps a token.',
          )
        : null,
    ),
    q(
      'Who can see my email address?',
      p('You and the club’s organizers. Other members see your name, photo, bio and what you’re reading.'),
    ),
    q(
      'Does Stoa track me or show ads?',
      p(
        'No. There are no ads, and Stoa adds nothing that follows you from site to site. On stoareads.com, Cloudflare Web Analytics counts visits to its public pages. It sets no cookie and doesn’t know who you are. Stoa sets one cookie, to keep you signed in, and scripts on the page can’t read it. Book covers load from Open Library or Google Books, and Google may set its own cookie when it sends one.',
      ),
    ),
    q(
      'Does anything leave Stoa?',
      p(
        'A few things, only to make features work. Book searches go to ',
        h('a', { href: 'https://openlibrary.org' }, 'Open Library'),
        '. Book covers come from Open Library, which the Internet Archive runs, and from Google Books, so your browser asks them for each image. They see your internet address, your browser type and which cover was asked for, not your Stoa account or the page you were on, and Google may set a cookie of its own. A gathering’s title and suggested dates go to Venn for the date poll; your name goes there only if you type it into the poll.',
        config.email ? ' Emails are sent through an email service, which sees the address and the message.' : '',
        config.ask || config.questions
          ? ' If you use “Tell us what you’re after” or an organizer drafts discussion questions, what you type (and the book’s title and author) goes to Anthropic (Claude). Nothing from your books, ratings or list goes to any model. Never your name, email or anything your club wrote.'
          : '',
      ),
      config.amazonAffiliate
        ? p(
            'Book links to Amazon carry Stoa’s Associates tag, so Stoa may earn a small commission if you buy. It costs you nothing, and it never decides which books we recommend.',
          )
        : null,
    ),
    q(
      'What happens to my data if I leave or delete my account?',
      p(
        config.site
          ? 'Leaving ends your membership. Your reviews and posts stay with the club, shown as a former member’s, so its history stays whole. Your account and your own books stay yours.'
          : 'Leaving deletes your membership, your sign-ins and your email address. Your reviews and posts stay with the club, shown as a former member’s, so its history stays whole.',
      ),
      p(
        'Deleting your account, at the bottom of ',
        settings(),
        verbD(
          ', also erases your reviews, posts, reactions, RSVPs and open votes, and your own books once no other club of yours holds them. Books you suggested and gatherings you hosted stay with the club, without your name.',
          ', also erases your reviews, posts, reactions, RSVPs and open votes, and your own books once no other club of yours holds them. Books you nominated and gatherings you hosted stay with the club, without your name.',
        ),
      ),
    ),
    q(
      'Who runs this?',
      config.site
        ? p('This club lives on StoaReads, which hosts clubs for free.')
        : p(`${appName()} runs its own copy of Stoa, so your club’s data lives in its own database.`),
      config.site
        ? p(
            'The full ',
            h('a', { href: `${config.site}/privacy` }, 'privacy policy'),
            ' and ',
            h('a', { href: `${config.site}/terms` }, 'terms'),
            ' are on StoaReads.',
          )
        : null,
    ),
  ];

  render(
    h(
      'section',
      { class: 'narrow help' },
      h('p', { class: 'eyebrow' }, appName()),
      h('h1', {}, 'Help and privacy'),
      h(
        'p',
        { class: 'lede' },
        'Short answers to the everyday questions. Still stuck? Ask your organizer: they can do most things for you.',
      ),
      h(
        'nav',
        { class: 'help-toc', 'aria-label': 'On this page' },
        h('a', { href: '#account' }, 'Your account'),
        h('a', { href: '#club' }, 'Using the club'),
        h('a', { href: '#privacy' }, 'Privacy'),
      ),
      faqs,
    ),
  );
}
