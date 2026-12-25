import type { Block } from './legal';

export interface HelpArticle {
  slug: string;
  title: string;
  /** Answers the title by itself, for search results and the top of the page. */
  summary: string;
  questions: readonly { q: string; a: readonly Block[] }[];
}

export const HELP: readonly HelpArticle[] = [
  {
    slug: 'send-a-file',
    title: 'How do I send a file securely?',
    summary:
      'Choose the file on the home page, press "Seal and get link", and send that link. You need no account for files up to 25 MB.',
    questions: [
      {
        q: 'What does the other person need?',
        a: [
          'Only the link and a current browser. They open it, press "Open it", and their browser decrypts it. A file goes to their downloads. They need no account and no program.',
        ],
      },
      {
        q: 'Can I send a text instead of a file?',
        a: [
          'Yes. Choose "Text" on the home page and type or paste it, up to 256 KB. It is sealed in the same way. After the other person presses "Open it", the text appears on their page with a button to copy it.',
        ],
      },
      {
        q: 'Should I add a password?',
        a: [
          'Add one if someone else might read the message with the link in it, for example a shared mailbox. Tell the other person the password in a different way, such as by phone. After five wrong tries the link locks for a minute, and longer after every five more. After 20 wrong tries in a row it ends for good, and you have to send a new one.',
        ],
      },
      {
        q: 'What does "Open once" mean?',
        a: [
          'The link stops after the first opening. It is on unless you turn it off. Looking at the page does not count, only pressing the button. If the connection breaks during that download, the same page can continue for 30 minutes.',
        ],
      },
      {
        q: 'Can I take a file back?',
        a: [
          'Yes. Press "Stop this link" right after sending, or use your history if you have an account. The link stops at once. Someone who already saved the file still has it.',
        ],
      },
      {
        q: 'Someone gave me their inbox link. How do I send to it?',
        a: [
          'Open the link and choose what to send, or turn on "Send to an inbox link" when you send something and paste it there. You get no link to pass on, because it goes straight into their inbox. They can open it as often as they like until they delete it, for 7 days at most. With an account you can see whether they opened it, and take it back.',
        ],
      },
      {
        q: 'How do I receive files from other people?',
        a: [
          'Make an [inbox link](/account/inbox) in your account and give it to them. They can send to you without an account, and only you can open what they send. Your inbox also keeps a history of what arrived.',
        ],
      },
    ],
  },
  {
    slug: 'encryption',
    title: 'Can Sealhand read my files?',
    summary:
      'No. Your browser encrypts the file before it is uploaded, and the key is in the part of the link after the # sign, which browsers never send to a server.',
    questions: [
      {
        q: 'What can Sealhand see?',
        a: [
          'How big a file is, when it was sent and opened, and network addresses while a request is handled. With an account, also your email address and which files are yours. It cannot see the file, its name, or the key.',
        ],
      },
      {
        q: 'Which encryption is used?',
        a: [
          'Files use the open age format with a key exchange that combines X25519 and ML-KEM-768, so it is also meant to hold against future quantum computers. Passwords are strengthened with Argon2id. We use published libraries and did not invent our own encryption.',
          'The [technical description]({source}) is in our public source code.',
        ],
      },
      {
        q: 'Do I have to trust you?',
        a: [
          'Partly. Your browser gets its code from us, so a hacked server could send code that steals keys. We publish our source code and make builds that anyone can compare with this site, which makes this easier to notice. It does not make it impossible.',
          'If that risk is too high for you, use the [age tool](/without-sealhand) on your own computer.',
        ],
      },
      {
        q: 'Has Sealhand been audited?',
        a: [
          'Not by an outside party. We reviewed it ourselves and publish what we found, including the risks that remain.',
        ],
      },
      {
        q: 'What if Sealhand closes?',
        a: [
          'If you kept a locked copy and its key, a free tool still [opens your file](/without-sealhand) without us.',
        ],
      },
    ],
  },
  {
    slug: 'payment-details',
    title: 'How do I send bank details safely?',
    summary:
      'Send them as signed payment details, then read six words to the person paying by phone. If the words match, the account number was not changed on the way.',
    questions: [
      {
        q: 'Why not just use email?',
        a: [
          'Criminals who get into a mailbox change the account number in an invoice and leave the rest as it was. The money then goes to them. Checking over a second channel, such as a phone call, is what stops this.',
        ],
      },
      {
        q: 'How does it work?',
        a: [
          [
            'In your account, choose "Send payment details" and fill them in. Your device signs them.',
            'Send the link to the person paying.',
            'They call you on a number they already had. You read the six words to them.',
            'The account number appears when they confirm that all six words match.',
          ],
        ],
      },
      {
        q: 'What if my details change later?',
        a: [
          'If the person paying has an account and confirmed your details before, Sealhand warns them when the account number or your key is different. They should then call you again.',
        ],
      },
      {
        q: 'What does Sealhand not do?',
        a: [
          'It does not move money, and it does not check who owns a bank account. It also cannot help if you confirm the words with a number from the same message.',
        ],
      },
      {
        q: 'Which accounts can I send?',
        a: [
          'An IBAN, a US or UK bank account, and a Bitcoin or Ethereum address. We check that these are well formed. For anything else, such as a mobile wallet, choose "Something else" and describe it in your own words. We cannot check that for typing errors.',
        ],
      },
    ],
  },
  {
    slug: 'receipts',
    title: 'Can I prove that a file was opened?',
    summary:
      'Yes, for files sent from an account. You get a signed receipt when someone with the link opens the file. It does not show who that person was.',
    questions: [
      {
        q: 'Where do I find it?',
        a: [
          'In [your sent files](/account/sent), under the file. You can save it and give it to others.',
        ],
      },
      {
        q: 'How does someone check a receipt?',
        a: [
          'On [Check a receipt](/receipts). Their browser checks the signature and that the receipt is in our public log.',
        ],
      },
      {
        q: 'Can a receipt be faked?',
        a: [
          'We cannot make one, because we do not have the key. The sender has it, so a sender could make a receipt by opening their own file. A receipt helps honest people keep records. It is not proof against the sender.',
        ],
      },
    ],
  },
  {
    slug: 'account-and-password',
    title: 'What if I forget my password?',
    summary:
      'Use the recovery key you saved when you made your account. If you have lost both, nobody can open your account, not even us.',
    questions: [
      {
        q: 'What makes a good password?',
        a: [
          'Length. An account password needs 15 to 128 characters, and four or more random words are easy to type and hard to guess. We do not ask for capitals or symbols. We refuse common passwords and ones with your email name in them. "Suggest a strong password" makes one for you, and your browser or password manager can keep it.',
        ],
      },
      {
        q: 'How do I use my recovery key?',
        a: [
          'Go to [Recover your account](/recover), confirm your email address, and enter the key, which has 40 letters and numbers. You then choose a new password, and your files and history are still there.',
        ],
      },
      {
        q: 'Why can you not reset it for me?',
        a: [
          'Your password encrypts your account, and we never receive it. If we could reset it, we could also read what you keep.',
        ],
      },
      {
        q: 'I lost both. What now?',
        a: [
          'Your account cannot be opened any more. Links you already sent keep working until they expire. Write to {email} and we can delete the account, so that you can make a new one with the same address.',
        ],
      },
      {
        q: 'Can I ask for a second step when I sign in?',
        a: [
          'Yes. In [Settings](/account/settings), set up an authenticator app by scanning a picture or typing a key, and enter the code it shows. From then on we ask for a code when you sign in, and before you change your email, password, recovery key or this setting. You can switch it off again there.',
        ],
      },
      {
        q: 'I lost the phone with my authenticator app.',
        a: [
          'Use one of the ten backup codes you saved when you set it up. Each works once. Then switch the app off in Settings and set it up on your new phone. Without a phone and without a backup code we cannot let you in, because we have no safe way to tell you from someone else.',
        ],
      },
      {
        q: 'Why was I signed out?',
        a: [
          'After 15 minutes without a click, a key or a scroll we sign you out in every tab, so that nobody else can use your account on a computer you left. We warn you a minute before. A file that is being sent or opened counts as activity.',
        ],
      },
      {
        q: 'Can I change my email address?',
        a: [
          'Yes, in [Settings](/account/settings). We ask for your password, and send a code to the new address. Your files, your inbox link and your recovery key stay the same.',
        ],
      },
      {
        q: 'Why do I have to unlock my account again?',
        a: [
          'After the page is reloaded, your keys are gone from memory. You are still signed in, but your password is needed to unlock them. This protects you if someone else uses your computer.',
        ],
      },
      {
        q: 'The code did not arrive.',
        a: [
          'Look in your spam folder for "Your Sealhand code" and check the address for typing errors. The email comes from an address that ends in brevosend.com, the service that sends our emails. A code works for 15 minutes, and you can ask for five an hour.',
        ],
      },
      {
        q: 'I closed the page while signing up.',
        a: [
          'Open the sign-up page again in the same browser. Within 15 minutes of confirming your email you go on where you stopped. Later, up to a day, your email, name and country are still filled in, but we send a new code first. Your password is never kept, so you type it again.',
          'If you had already made the account but not saved the recovery key, sign in and make a new key in your settings.',
        ],
      },
    ],
  },
  {
    slug: 'limits',
    title: 'How big can a file be?',
    summary:
      'Up to 25 MB for 24 hours without an account, and up to 50 MB for 7 days with a free account.',
    questions: [
      {
        q: 'What are all the limits?',
        a: [
          [
            'Without an account: 25 MB per file, kept for up to 24 hours.',
            'With an account: 50 MB per file, kept for up to 7 days, and 150 MB in total at one time.',
            'Sent to an inbox: 25 MB per file, kept for up to 7 days.',
            'Downloads: 500 MB per day for one network.',
          ],
        ],
      },
      {
        q: 'My file is bigger. What can I do?',
        a: [
          '[Lock it on your device](/lock). That uploads nothing, so our limit does not apply. You can then send the locked file with any service, or put it on a USB stick. Very large files depend on your browser and free disk space.',
        ],
      },
      {
        q: 'Why does it say "Our storage is full"?',
        a: [
          'Everyone shares a small amount of free storage and traffic. When it is used up, new files wait until older ones expire. Files already sent still work.',
        ],
      },
      {
        q: 'Does it cost anything?',
        a: ['No. There is no paid plan and no trial.'],
      },
    ],
  },
  {
    slug: 'problems',
    title: 'Why does my link not work?',
    summary:
      'Most often the last part of the link is missing, or the file has expired. Copy the whole link again, including everything after the # sign.',
    questions: [
      {
        q: 'It says "Part of this link is missing".',
        a: [
          'The key is after the # sign. Some chat programs cut it off, or stop the link at a line break. Ask the sender to send the whole link again.',
        ],
      },
      {
        q: 'It says "This link no longer works".',
        a: [
          'It expired, was already opened the allowed number of times, the sender stopped it, or someone entered a wrong password 20 times in a row. We cannot bring it back. Ask the sender for a new link.',
        ],
      },
      {
        q: 'The download stops or never starts.',
        a: [
          'Keep the page open until it says that it is done. If it stops, try again or use another browser. In a private window the file must fit in memory, so use a normal window for large files.',
        ],
      },
      {
        q: 'It says that the file is damaged or was changed.',
        a: [
          'Do not use what was saved. Try again once. If it happens again, ask the sender for a new link, and tell us at {email}.',
        ],
      },
    ],
  },
];
