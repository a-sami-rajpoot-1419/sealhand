import type { LegalId } from '@sealhand/shared';

/** A paragraph, or a list when it is an array. Links are written as [text](/path). */
export type Block = string | readonly string[];

export interface LegalDocument {
  id: LegalId;
  title: string;
  /** One sentence for search results and the top of the page. */
  summary: string;
  sections: readonly { title: string; body: readonly Block[] }[];
}

/**
 * A changed text needs a new version in packages/shared/src/legal.ts and a new migration.
 * `pnpm test` says so when one is missing.
 */
export const LEGAL: readonly LegalDocument[] = [
  {
    id: 'terms',
    title: 'Terms of service',
    summary: 'The agreement between you and the operator of Sealhand when you use the service.',
    sections: [
      {
        title: 'Who we are',
        body: [
          'Sealhand is run by {name}, an independent developer in {country}. It is not a company. You can write to {email}. "We" means {name}, and "you" means the person using Sealhand.',
          'By sending something or making an account you agree to these terms and to the [acceptable use rules](/legal/acceptable-use). If you use Sealhand for an organisation, you confirm that you may agree for it.',
        ],
      },
      {
        title: 'What Sealhand does',
        body: [
          'Sealhand encrypts files, texts and payment details in your browser, stores the encrypted copy for a limited time and gives you a link. It is free, and the limits are listed on the [limits page](/help/limits).',
          'We never receive your files in readable form, your password, your recovery key or the keys to your files. There is one exception: someone who can open a file and reports it may choose to give us the key of that one file. This has a consequence you accept by using Sealhand: if you lose them, we cannot get your data back.',
        ],
      },
      {
        title: 'Your part',
        body: [
          [
            'You must be at least 18, or old enough to make a contract where you live.',
            'Keep your password, your recovery key and your links safe. Anyone who has a whole link can open its file, unless you added a password.',
            'Keep your own copy of anything you send. Sealhand is a way to hand something over, not a backup.',
            'Only send what you have the right to send.',
          ],
        ],
      },
      {
        title: 'Payment details',
        body: [
          'Sealhand can show that payment details were not changed on the way. It does not move money, and it does not check who owns a bank account. Confirm the six words by phone, using a number you already had, before you pay.',
        ],
      },
      {
        title: 'Receipts',
        body: [
          'A receipt shows that someone with the link opened the file. It does not show who that person was, and it is not a qualified electronic signature or registered delivery.',
        ],
      },
      {
        title: 'Your content',
        body: [
          'What you send stays yours. You allow us only to store the encrypted copy and to pass it to people who have the link, until it expires or you stop it.',
        ],
      },
      {
        title: 'When we can stop a file or an account',
        body: [
          'We can stop a link, and block its sender after checking the file, when it breaks the acceptable use rules, when the law requires it, or when it puts the service or other people at risk. How that works, and how to object, is described under [reports and takedowns](/legal/takedown).',
          'You can stop any link yourself and delete your account at any time in Settings.',
        ],
      },
      {
        title: 'Availability',
        body: [
          'Sealhand runs on limited free capacity. It can be full, slow or offline, and we do not promise that it is always available. We can change or end the service. If we end it, we will say so on this site at least 30 days before, unless something outside our control prevents that.',
        ],
      },
      {
        title: 'Responsibility',
        body: [
          'Sealhand is provided as it is. No outside party has audited it yet. As far as the law allows, we are not responsible for lost files, lost profit or other indirect loss.',
          'Nothing in these terms limits responsibility that the law does not let us limit, such as for intent, gross negligence, or death or injury. If you are a consumer, the rights your law gives you always apply.',
        ],
      },
      {
        title: 'Changes and law',
        body: [
          'When these terms change, we publish a new version with its date. If you have an account, we ask you to agree the next time you open it.',
          'The law of {country} applies. If you are a consumer, the mandatory protection of the country you live in still applies, and you can go to court there.',
        ],
      },
    ],
  },
  {
    id: 'acceptable-use',
    title: 'Acceptable use',
    summary: 'What Sealhand must not be used for, and what happens when it is.',
    sections: [
      {
        title: 'Do not use Sealhand for',
        body: [
          [
            'Viruses, ransomware or other harmful programs, or to control them.',
            'Fraud, phishing, or pretending to be another person or company.',
            'Sexual content involving children. We report it to the authorities.',
            'Threats, harassment, or private information or images shared to hurt someone.',
            'Work that belongs to someone else, shared without permission.',
            'Anything else that is illegal where you or we are.',
          ],
        ],
      },
      {
        title: 'Do not work against the service',
        body: [
          [
            'Do not get around size, time or rate limits, for example with many accounts or networks.',
            'Do not use Sealhand to host downloads for the public.',
            'Do not attack it or overload it. Careful security research is welcome under the [security policy](/legal/security).',
          ],
        ],
      },
      {
        title: 'What happens',
        body: [
          'Files are encrypted before they reach us, so we cannot check them by ourselves. We act on reports. When a report holds up, we stop the link. We block a sender only after a person has opened the file and seen that it breaks these rules, which needs a report that shares its key: for 7 days the first time, for 30 days the second time, and an account for a year from the third time.',
          'If you received something harmful, [report it](/report).',
        ],
      },
    ],
  },
  {
    id: 'privacy',
    title: 'Privacy policy',
    summary: 'What Sealhand knows about you, why, how long it is kept, and what your rights are.',
    sections: [
      {
        title: 'Who is responsible',
        body: [
          '{name}, an independent developer in {country}, is responsible for your data. Write to {email} with any question about it.',
        ],
      },
      {
        title: 'What we cannot see',
        body: [
          'Your browser encrypts these before anything is sent. We store some of them, but only in a form we cannot read:',
          [
            'Your files and texts, their names and their types.',
            'Payment details, and the payees you confirmed.',
            'Your first and last name, and your country if you choose one.',
            'The labels in your history, messages sent to your inbox, and your list of what you sent to the inboxes of others.',
            'Your password and your recovery key. These never reach us at all.',
          ],
          'There is one exception. Someone who can open a file, such as the person you sent it to, may report it and choose to give us its key. A person can then open that one file to check the report. We cannot open any other file with that key.',
        ],
      },
      {
        title: 'What we store, and for how long',
        body: [
          [
            'Your email address, if you make an account: until you delete the account. An address that never becomes an account is deleted about a day after its last use.',
            'About each file: its size, when it was sent, when it expires, how often it was opened and whether it has a password. Without an account this is deleted about a day after the file. With an account it stays in your history until you delete the account.',
            'The encrypted files: until they expire, reach their number of openings, or you stop them. They are then deleted, normally within an hour. A file that was reported together with its key is kept until we have checked it, at most 7 days after the report.',
            'Receipts for files sent from an account: until you delete the account. A public log keeps a fingerprint of each receipt for good. It contains no name, address or file, and cannot be turned back into one.',
            'Your name and country, locked with your own key: until you delete the account.',
            'What arrived in your inbox: its size, its dates and whether you opened it stay in your history for 180 days, or until you remove the entry. We also keep your own list of what you sent to the inboxes of others for 180 days. It is locked with your key and not linked to the file.',
            'If you switch on an authenticator app: the secret it shares with us, and a code made from each of your backup codes, until you switch it off or delete the account.',
            'Your sign-in: until you sign out or do nothing for 15 minutes, and never longer than 14 days. We keep the time of your last activity for this.',
            'Your network address: not stored as it is. We turn it into a code with a secret key, to limit abuse, and delete that code after about 2 days.',
            'Reports about harmful files, with your email address if you give one: 180 days. Each one is also sent to our own mailbox by email. The key of the reported file, if you share it: until we have checked the file, at most 7 days.',
            'A reported file that we open to check it: only in the browser or on the computer of the person who checks it, until the report is decided.',
            'Blocked senders, as a code made from the network or email address: until 90 days after the block ends.',
            'Which version of the terms you accepted, and when: until you delete the account.',
          ],
          'Our own logs contain errors and times. They contain no network addresses, email addresses, links or file ids.',
        ],
      },
      {
        title: 'The browser extension',
        body: [
          'The Sealhand extension works without an account and follows the same rules as this site. It differs in these points:',
          [
            'It contacts our server only, and only when you send, open, check, stop or report something. It then sends what this site would send for the same step: the locked file, its size and your choices.',
            'It never reads the pages you visit. When you choose "Seal this text" or "Open with Sealhand", your browser gives it that text or link. It keeps this in memory until its page has read it, and sends a text only after you press the button to seal it.',
            'It does not use your sign-in on this site, even if you are signed in.',
            'It remembers light or dark colours in your browser, if you press that button. Removing the extension removes this.',
          ],
          'It has no analytics and collects no list of who installed it. The store you got it from may count installations under its own policy.',
        ],
      },
      {
        title: 'Why we may do this',
        body: [
          [
            'To provide what you asked for, such as sending a file or keeping an account. This is needed for our agreement with you.',
            'To keep the service safe and fair, such as limits, reports and blocks. This is our legitimate interest.',
            'To follow the law, when an authority can legally require something from us.',
          ],
          'We do not sell data, show advertising, build profiles or use your data to train AI. No decision with a legal effect on you is made only by a computer.',
        ],
      },
      {
        title: 'Who else handles it',
        body: [
          'We use a few companies to run Sealhand. The [list of subprocessors](/legal/subprocessors) says who they are, what they do and what they can see. Some are based in the United States. Where your law requires it, transfers are covered by the standard contract clauses in our agreements with them.',
          'If an authority demands data, we can only hand over what is listed on this page. We have no key to your files, except for a file whose key was shared in a report that we have not finished checking.',
        ],
      },
      {
        title: 'Your rights',
        body: [
          'Depending on where you live, you can ask for a copy of your data, have it corrected or deleted, limit or object to its use, or take it elsewhere. In Settings you can change your name and email address, download your data and delete your account yourself. For anything else, write to {email}. We answer within one month.',
          'You can also complain to the data protection authority where you live.',
        ],
      },
      {
        title: 'Children',
        body: ['Sealhand is not meant for children, and we do not knowingly keep data about them.'],
      },
      {
        title: 'Changes',
        body: [
          'When this policy changes, we publish a new version with its date. Older versions stay in our public source code.',
        ],
      },
    ],
  },
  {
    id: 'cookies',
    title: 'Cookies and browser storage',
    summary:
      'Sealhand uses one cookie for visitors, to keep you signed in. There is no tracking or advertising.',
    sections: [
      {
        title: 'The whole list',
        body: [
          [
            '__Host-session, a cookie. It keeps you signed in, and is set when you confirm your email address or sign in. It lasts 15 minutes while you sign up. After that it ends when you sign out or do nothing for 15 minutes, and after 14 days at the latest.',
            'signed-in, in browser storage. It remembers that you may have a sign-in cookie, so the page knows whether to ask. It stays until you sign out.',
            'confirming, in browser storage. While you sign up or recover an account it keeps your email address, how far you got, and the name and country you typed, so that you can go on after closing the page. Never your password. It is deleted when you are done, and no longer used after a day.',
            'last-active, in browser storage. It is the time you last did something while signed in, so that all your tabs can sign you out together after 15 minutes.',
            'reloaded-at, in browser storage. It is set only when a part of the site did not load, so that the page tries again once and not over and over. It ends with the tab.',
            'theme, in browser storage. It remembers light or dark colours, and is set only when you press that button.',
            'A helper that your browser keeps, with a copy of our public pages. It sends large files straight to your disk, and shows the site when your connection fails. It keeps no file and no link of yours.',
            '__Host-review, a cookie. Only the person who checks reports gets it, for one hour.',
          ],
        ],
      },
      {
        title: 'Why there is no consent banner',
        body: [
          'Everything above is needed for something you asked for, so there is nothing to choose. We use no analytics, no advertising and no code from other companies. If that ever changes, we will ask first, and "no" will be as easy as "yes".',
          'You can delete all of it in your browser settings. You will then be signed out.',
        ],
      },
    ],
  },
  {
    id: 'takedown',
    title: 'Reports and takedowns',
    summary: 'How to report a harmful or stolen file on Sealhand, and how to object to a takedown.',
    sections: [
      {
        title: 'Report a file',
        body: [
          'Use the [report form](/report), or the "Report this file" button where you received it. We need the link and a reason. Your browser removes the secret part of the link before sending, so a report alone does not let us open the file.',
          'If you have opened the file, you can also choose to let us check it. Your browser then sends the key of that one file, sealed so that only the person who handles reports can use it. We keep the locked file for this until it is checked, at most 7 days. If you do not share the key, tell us what you saw and how you know.',
        ],
      },
      {
        title: 'Copyright',
        body: [
          'If your work was shared without permission, choose "My work, shared without permission" and include:',
          [
            'What the work is, and that you own it or may act for the owner.',
            'That you believe in good faith that the use is not allowed.',
            'That what you wrote is true, and your name and email address.',
          ],
          'You can also send this to {email}.',
        ],
      },
      {
        title: 'What we do',
        body: [
          'A person reads every report. If it holds up, the link stops at once and the file is deleted. We block the sender only after a person has opened the file and seen that it breaks the [rules](/legal/acceptable-use), because anyone can claim something about a file that we cannot see. If you gave an email address, we may write back with a question or the result.',
          'The report reaches that person by email, with a link that starts one review of that one file and then stops working. A shared key lets them open the file once, also when its own link is used up.',
        ],
      },
      {
        title: 'If your file was removed',
        body: [
          'Your history shows such a file as "Removed after a report". If you think this was a mistake, write to {email} within 6 months and say why. A person looks at it again.',
          'If we blocked you and you think that is wrong, write to the same address. We look at the decision again, and end the block if it was a mistake.',
          'Reports that are knowingly false can also lead to a block.',
        ],
      },
      {
        title: 'Contact for authorities',
        body: ['Authorities can write to {email} in English.'],
      },
    ],
  },
  {
    id: 'subprocessors',
    title: 'Subprocessors',
    summary: 'The companies that help run Sealhand, what each one does and what it can see.',
    sections: [
      {
        title: 'Cloudflare',
        body: [
          'Cloudflare, Inc., United States. It delivers the site and runs our server code, in many places around the world. It handles your network address and the encrypted data that passes through. It sees each address you visit here, but not the secret part of a link, because browsers never send that.',
        ],
      },
      {
        title: 'Supabase',
        body: [
          'Supabase, Inc., United States, with our database in {region}. It stores the encrypted files, the database and account email addresses, and checks sign-in codes. It receives your network address when you ask for a code or sign in, and keeps its own security logs.',
        ],
      },
      {
        title: 'Brevo',
        body: [
          'Sendinblue SAS, trading as Brevo, France. It delivers our emails. For a sign-in code it sees your email address and that message. For a report it sees what the report says, including an email address left in it, because we send reports to our own mailbox. It never receives files, or the links and keys that open them.',
        ],
      },
      {
        title: 'Changes',
        body: [
          'We update this page before a new company starts handling your data, and give the page a new date.',
        ],
      },
    ],
  },
  {
    id: 'security',
    title: 'Security policy',
    summary: 'How to report a security problem in Sealhand, and what you can expect from us.',
    sections: [
      {
        title: 'Report a problem',
        body: [
          'Write to {email}. Say what you found, how to repeat it and what someone could do with it. Please do not put it in a public issue first.',
          'We reply within 5 days and tell you what we plan to do. We cannot pay rewards, but we will thank you by name if you want.',
        ],
      },
      {
        title: 'Rules for testing',
        body: [
          [
            'Use only your own accounts and files.',
            'Do not overload the service, and do not send spam or trick people.',
            'Stop when you have shown the problem. Do not keep data that belongs to others.',
            'Give us 90 days to fix it before you publish.',
          ],
          'If you follow these rules, we will not take legal action against you.',
        ],
      },
      {
        title: 'What is already known',
        body: [
          'The limits of our design, and the risks we accept, are listed in our [public source code]({source}). No outside party has audited Sealhand yet.',
        ],
      },
    ],
  },
];
