import type { Metadata } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { gaEnabled } from '@/lib/analytics'
import { CONTACT_EMAIL } from '@/lib/contact'
import { USERWAY_ACCOUNT } from '../components/UserWay'

export const metadata: Metadata = {
  title: 'Privacy · Autinerary',
  description: 'What Autinerary collects, why, who else handles it, and what you can do about it.',
}

// Where privacy questions and requests go (lib/contact.ts).
const CONTACT = CONTACT_EMAIL
const UPDATED = '27 December 2026'

// Sponsored listings (STEP 83; lib/sponsored.ts): what this page says changes when the team turns them on.
const SPONSORED = process.env.NEXT_PUBLIC_SPONSORED === 'on'
// One-click sign-up (STEP 90; lib/signups.ts): the same.
const SIGNUP = process.env.NEXT_PUBLIC_ONE_CLICK_SIGNUP === 'on'

const PROVIDERS: { name: string; does: string; gets: string }[] = [
  { name: 'Supabase', does: 'Database, sign-in and file storage', gets: 'Everything saved in your account, stored in the United States (Ohio)' },
  { name: 'Vercel', does: 'Hosts the Autinerary and ResourceHub websites', gets: 'Your requests to the websites' },
  { name: 'Render', does: 'Runs our planning service', gets: 'What is needed to create and adapt your plan' },
  {
    name: 'Google Cloud Vertex AI (Gemini)',
    does: 'Writes plans and suggestions and answers questions via a US endpoint',
    gets: `Depending on the feature: goals, general norms you shared for planning and your preferences; a journal entry for a reading; goal helper text; assistant questions, selected plan details and About me if you choose to share it; Help questions; some ResourceHub search sentences; the steps of your plan, to translate them if you read the app in another language; a photo or list you choose to import for review${SIGNUP ? '; form labels when a provider’s sign-up form needs interpreting' : ''}. We don’t submit your separate private matching filters or Path Market stories for these purposes. Google may process and retain request data under the applicable cloud agreement and safety settings`,
  },
  {
    name: 'Google Cloud (the safety check)',
    does: 'Checks what you write to the assistant, or to an agent on our cloud model, and the answer, before you see it, and a journal entry for signs of danger; only when Gemini reads it anyway',
    gets: 'Your message and the answer, or the entry. Automated checks try to hide contact details, ID numbers and passwords in text but may miss them. Autinerary doesn’t save a separate copy for this check',
  },
  {
    name: 'OpenAI',
    does: `Checks for harmful content in an agent you share with other people, after our own checks for personal details pass, and in what you post in Tidbits${SIGNUP ? '. Looks on the web for the website or email of a listing that has none' : ''}`,
    gets: `The agent’s name, purpose and instructions, not the creator’s account details; your Tidbits posts, comments and answers, to flag anything a moderator should read${SIGNUP ? '; a listing’s name and place' : ''}. Provider processing and retention are subject to the applicable service terms`,
  },
  { name: 'Resend', does: 'Sends our emails', gets: 'Your email address and the email itself' },
  {
    name: 'Hugging Face and GitHub',
    does: 'Store the open models (and the WebLLM code that runs them) your browser downloads, if you use a model in your browser',
    gets: 'Your network address and which model files your browser downloads; nothing about you or your account',
  },
  {
    name: 'Stripe',
    does: 'Takes payments for paid plans, if you choose one, for anything you buy from a vendor through ResourceHub (on the vendor’s own Stripe account), and for a sponsored listing’s budget, if you manage a listing',
    gets: 'Your email address, your card (we never see its number), your billing or shipping address when needed, and what you are paying for. Stripe keeps payment records as tax law requires, even after you delete your account',
  },
  { name: 'Jitsi Meet (8x8)', does: 'Video rooms for calls booked in Hare World, and for a meeting with a team member when you choose “Make a free video link”, if you join one', gets: 'What any video call needs: your video, sound and the name you type when you join. Not used if you paste your own link' },
  {
    name: 'Twilio',
    does: 'Sends reminder texts, and the code that confirms your number, if you choose reminders by text',
    gets: 'Your mobile number and the text',
  },
  {
    name: 'Your browser’s speech service (for example Google in Chrome, Apple in Safari, Microsoft in Edge)',
    does: 'Understands voice commands, if you turn them on in Accessibility (or choose low vision or blind) and press the microphone',
    gets: 'What you say while the microphone is on. Autinerary gets only the words, and keeps no recordings',
  },
  {
    name: 'Your browser’s notification service (for example Google, Apple or Mozilla)',
    does: 'Delivers notifications, if you turn them on for a device',
    gets: 'An address for your device and the notification, which is encrypted so the service cannot read it',
  },
  {
    name: 'Google',
    does: gaEnabled()
      ? 'Sign in with Google, our feedback form (Google Forms), maps and Street View of places in ResourceHub, and Google Analytics if you allow it'
      : 'Sign in with Google, our feedback form (Google Forms), and maps and Street View of places in ResourceHub',
    gets: gaEnabled()
      ? 'Only what you share through them, if you use them. A map or Street View gets the place it shows and your network address. Google Analytics gets which pages you open and the same counts described under "How the app is used", never anything you type'
      : 'Only what you share through them, if you use them. A map or Street View gets the place it shows and your network address',
  },
  { name: 'OpenStreetMap', does: 'Finds the map position of the city you enter, and shows the map on a ResourceHub listing', gets: 'The place name or the map area, and your network address; not who you are' },
  { name: 'OpenFreeMap (through Cloudflare)', does: 'The 3D view of a place in ResourceHub, if you open it', gets: 'Your network address and the pieces of map for that area' },
  { name: 'Open-Meteo', does: 'Weather forecasts, if you turn weather on', gets: 'Your approximate location' },
  ...(USERWAY_ACCOUNT
    ? [{ name: 'UserWay', does: 'The accessibility menu (the round button), if you open it', gets: 'Your requests for it, the page you are on, and the settings you choose in it, under UserWay’s own privacy policy' }]
    : []),
]

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-10">
      <h2 id={id} className="text-xl font-bold text-slate-900">{title}</h2>
      <div className="mt-3 space-y-3 text-slate-800 leading-relaxed">{children}</div>
    </section>
  )
}

function Sub({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-5">
      <h3 className="font-semibold text-slate-900">{title}</h3>
      <div className="mt-1.5 space-y-2">{children}</div>
    </div>
  )
}

function List({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-1.5 pl-6">{children}</ul>
}

const mail = (
  <a href={`mailto:${CONTACT}`} className="font-medium text-indigo-800 underline underline-offset-2">
    {CONTACT}
  </a>
)

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <article className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
        <p className="text-sm font-semibold text-indigo-800">Autinerary</p>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">Privacy</h1>
        <p className="mt-2 text-sm text-slate-700">Last updated {UPDATED}. Autinerary is in beta.</p>
        <p className="mt-6 leading-relaxed text-slate-800">
          This page explains what Autinerary collects, why, who else handles it, and what you can do about it. It covers
          the Autinerary app and ResourceHub, which share one account.
        </p>

        <Section id="short" title="The short version">
          <List>
            <li>We collect what you tell us, to build your plan and find services that fit. How the app is used is counted only if you allow it, to fix what is confusing.</li>
            <li>Some of it can be sensitive, like conditions or norms you share. That is always optional, and only used to personalize Autinerary for you.</li>
            {SPONSORED ? (
              <li>
                We don’t sell your information, and we don’t use it to train AI models. ResourceHub and the app show sponsored listings, always labelled
                “Sponsored”: they are chosen by what you are looking at, never by a profile of you, the business learns nothing about you, and a paid plan has
                none.
              </li>
            ) : (
              <li>We don’t sell your information, we don’t show ads, and we don’t use your information to train AI models.</li>
            )}
            <li>
              If you choose to tune your own model, it learns only from items you pick and approve, on your own device, and it
              stays there unless you share it, after checks that it doesn’t say your items back.
            </li>
            <li>
              With <strong>No-AI mode</strong> on, in Settings, nothing you type or have saved is sent to an AI model: ours,
              another company’s, or one on your own device.
            </li>
            <li>We are based in Canada. Your local privacy rights may also apply. Availability varies by country.</li>
            <li>Account data is stored in the United States. Processing can take place outside your country.</li>
            <li>You can ask to see, correct or delete your information at any time.</li>
          </List>
        </Section>

        <Section id="collect" title="What we collect">
          <Sub title="When you make an account">
            <List>
              <li>Your name, email address and password. Passwords are stored scrambled (hashed) by our sign-in provider, and nobody at Autinerary can see them.</li>
              <li>Your date of birth, to check that you are 18 or older.</li>
              <li>If you sign in with Google: the name, email address and profile picture Google shares with us. We never see your Google password.</li>
            </List>
          </Sub>
          <Sub title="When you set up and use your plan">
            <List>
              <li>Who you are here for, what you are looking for, and your goals, dreams and challenges.</li>
              <li>
                If you use the goal helper during setup, what you type is sent to Google’s Gemini to suggest goals. We don’t save the helper request to your account.
                We only count that the helper was used.
              </li>
              <li>
                If you add them, on your Path or in Settings: what motivates you and your life stage, your character and
                Dream Self choices, spirit animals, and display and accessibility settings.
              </li>
              <li>Your plan and progress: milestones, races, calendar tasks, Life Stats check-ins and reflections.</li>
              <li>
                Your achievements: which ones you’ve earned and when, so they stay earned. They come from how many friends
                you’re connected with and the date, and only you see them.
              </li>
              <li>
                For the Calendar’s Analysis: the day and hour you tick each plan task, the energy level you choose each day, and
                any Sunny Day or Grey Day you choose. Only you see them; the hours and energy levels are kept for six months.
              </li>
              <li>
                If you turn on daily reminders: the time you chose, your time zone, and how to reach you. For texts, your mobile
                number, which you confirm with a code we text to it.
              </li>
            </List>
          </Sub>
          <Sub title="Private norms and first-person stories (optional, adults only)">
            <p>Private norms are separate from your general profile. They can reveal sensitive details such as health, race, religion, caste or finances. If you save them, we keep your choices, connection, optional daily impact and consent date with your account, to find stories from people who share them. We don’t add these details to public profiles, group reports, ads or AI prompts.</p>
            <p>Submitting a story stores its text, optional country, permission, revision and review status. You choose separately whether to include matching tags. An authorised reviewer sees the text and submitted tags, not your account name. Approved stories are visible to eligible signed-in readers without your account, matching tags or impact scores. Someone could still recognise you, infer details from a match, or copy your words. Do not include names or identifying details about yourself or others.</p>
            <p>Matching uses up to three of your saved choices at a time and your connection to each. In Path Market you pick them. For “People with your mix” on your Path, and when you ask the Explorer what worked for others, we pick them, starting with the ones you said affect you most. It shows stories only when at least three other approved contributors who allowed matching share some of them. That limit does not guarantee anonymity. Neither permission allows research or AI training. If you put a first step in your own plan it becomes ordinary plan data.</p>
            <p>Delete private choices from your profile. Separately, edit matching permission or withdraw your story in Path Market. An edit removes it from listings until fresh consent and review. Withdrawal removes our listing, not existing copies. Account export includes your records. A full restart removes both, and importing a backup does not restore them.</p>
          </Sub>
          <Sub title="Optional pricing question at signup (adults only)">
            <p>We may ask what you would consider paying for Hurtle per month in US dollars. This is research, not an offer. Skip it without affecting your account. We don’t record a skipped or unconfirmed answer. Choosing “I wouldn’t pay” and agreeing to share it is a separate answer.</p>
            <p>Only if you tick the permission box, we try to save one answer with your account ID, permission version and date. Our team can use these answers to count interest at different prices. They aren’t anonymous, but don’t appear on your profile or go to billing, advertising, analytics services, AI or matching. No subscription, charge or change in access follows.</p>
            <p>Check or delete your answer under “Your pricing research answer” in Settings. It’s included in your account download, kept through a progress reset and removed on deletion or a full restart. A backup import can’t reinstate it. Deleting it won’t undo reports already made from combined totals.</p>
          </Sub>
          <Sub title="Information about yourself that you choose to share">
            <List>
              <li>Norms or conditions, for example autism or ADHD.</li>
              <li>If you fill it in, a more detailed profile about things like diagnoses, therapies, sensory needs and accommodations.</li>
              <li>
                If you write it, your About me: what you are good at, what helps, what is hard, and what you want people to know.
                Only you can see it. It goes to the assistant (and so to Google’s Gemini) only if you turn on “Share with the assistant”.
              </li>
              <li>If you write them, your Dream Self’s goals.</li>
            </List>
            <p>This is sensitive, so it is always optional. You can skip it, change it or remove it. We use it only to personalize your plan and recommendations.</p>
          </Sub>
          <Sub title="Location">
            <List>
              <li>The city, province and country you enter. We look up its approximate map position to show services near you.</li>
              <li>If you turn on the forecast in the Calendar, your browser shares your location, rounded to about 10 km before it is sent to Open-Meteo for a forecast. It is kept on your device, not with us. You can turn it off at any time.</li>
            </List>
          </Sub>
          <Sub title="In ResourceHub">
            <List>
              <li>Ratings and reviews, questions and answers in Tidbits, resources you save or suggest, photos you upload, and your community profile.</li>
              <li>Ratings, reviews, Tidbits posts and your community profile can be seen by other people using Autinerary.</li>
              <li>
                Services you add to your team and sign on, and the first meeting you schedule with one: how (video, phone or in
                person), when, and the link or the place. The details stay with your team, which only you can see. The time and
                “Video call with” the service go in your Autinerary calendar, which people you connect with can see. Nothing is
                sent to the service: if you email them, it is from your own email app.
              </li>
              <li>Comments you post on a service, which everyone using ResourceHub can see, with your display name.</li>
              <li>
                Your Community’s Choice nominations and votes. They are counted; nobody sees who nominated or voted for what.
              </li>
              <li>
                If you used a service before joining and want to rate it: that you said so, its code, and whether we confirmed
                it. The proof you email us is used only to check, and we delete the email once we have.
              </li>
              <li>When you accepted the Terms and Conditions, and which version.</li>
              <li>
                Some sentence searches can use Gemini to interpret your words. Protected searches and searches with AI turned off use directory filters without that AI step.
              </li>
              <li>Where offered, a separate outside search requires your agreement. Gemini gets a topic and generic search options, not your original search or place. Google Places gets the selected phrase, city and country. This can reveal the kind of support you seek. These results are unchecked and not added to our directory.</li>
              <li>Find A Helpline is an external website. We do not send a message, location, profile or query with that link. Opening it connects your device to that site under its own privacy policy.</li>
            </List>
          </Sub>
          {SIGNUP && (
            <Sub title="If you use Sign me up">
              <List>
                <li>
                  When you press Sign me up for a service, its own sign-up form is filled in for you: by the Autinerary extension in your
                  browser, or, where you don’t have it and the service allows it, by our server. Only then, and only your first and last
                  name and your account’s email address go to that service, as if you had typed them. You agree to that service’s terms,
                  which we show you first.
                </li>
                <li>
                  A new password is made for each account and shown to you once to save. Autinerary never keeps it, on our server or in
                  the extension, once you have seen it.
                </li>
                <li>
                  We keep which services you signed up for, when, what ran it, and how it ended, so the button can tell you. Never a
                  password. You can download it with your data.
                </li>
                <li>
                  For a local service with no online sign-up (a clinic, a program, a centre), Sign me up sends them your request instead:
                  by email from Autinerary where the listing has an address, or through the contact form on their website, filled in by
                  our server. Where their website has no form we can send, it is emailed to the address their website shows for it. It
                  carries your name, your account’s email address and what you choose to add (a phone number, who it is for, what you are
                  looking for, how you prefer to be contacted); you can read the message when you check your details. Their reply comes to you; we don’t see
                  it. You get a copy of an emailed request.
                </li>
                <li>
                  If a box on their form can’t be placed from its words, those words (never anything about you) go to Google’s Gemini to
                  work out what it asks. If it asks something only you can answer, or wants to check you’re not a robot, nothing is sent: we tell
                  you, and you can finish on their page. With the Autinerary extension, their form opens in your browser with everything
                  else filled in, for you to finish and send; the extension notes whether it went, and nothing else about the page.
                </li>
                <li>
                  For each step of your plan we suggest services near you that you can send a request to, using the city and province on
                  your profile. If a listing has no email or website, we look on the web for its own (OpenAI’s web search, with only the
                  listing’s name and place), and use what we find only if their own website confirms it. What we find is kept with the
                  listing, so nobody has to look again.
                </li>
                <li>
                  What you choose to add is saved with your details, so you don’t type it again; you can change it each time. We keep
                  which services you sent a request to, when, and how it went. A service can ask us to stop sending requests to its
                  address, and then none go.
                </li>
                <li>Accounts for people under 18 can’t use Sign me up: a parent or guardian signs up from their own account.</li>
              </List>
            </Sub>
          )}
          <Sub title="If you choose a paid plan, or free access">
            <List>
              <li>Your plan, whether it is paid up, and its dates, from Stripe. Never your card number.</li>
              <li>When your free month started and ends.</li>
              <li>The emails we sent about your plan (a copy of your agreement, reminders) and when, as a record that they went out.</li>
              <li>For free access: the code you used, or your school, or your town and what you wrote about your situation. Only the team reads it.</li>
              <li>If you tell us why you didn’t continue or cancelled, your answer. Only the team reads it.</li>
            </List>
          </Sub>
          <Sub title="If you sign the #FundAutinerary petition">
            <List>
              <li>
                Your name, email address, province, who you are asking (and which school, workplace or city), your comment, and a
                scrambled form of your network address, used only to stop floods.
              </li>
              <li>
                The number of signatures is public. Your first name and province are shown only if you choose. We may tell the
                people you asked how many signed, and show them names only of people who chose to show theirs.
              </li>
              <li>We email you about the campaign only if you tick that box.</li>
            </List>
          </Sub>
          <Sub title="If you buy through ResourceHub’s shop">
            <List>
              <li>Your order: what you bought, from which vendor, its price, and its status. You and the vendor can see it.</li>
              <li>Your name, email and shipping address, which the vendor receives to deliver it, and any return you start.</li>
              <li>Your cart, which only you can see.</li>
            </List>
          </Sub>
          <Sub title="What you like and avoid in products">
            <List>
              <li>If you choose to say what you like and avoid (crunchy, tagless, quiet...): only you can see your answers.</li>
              <li>
                They sort the shop for you, and group people with similar answers and norms into taste profiles. A taste profile is
                described only when ten or more people are in it, and nobody is ever shown who is in one.
              </li>
            </List>
          </Sub>
          <Sub title="If you manage a listing (Resource Accounts)">
            <List>
              <li>Your organization, role and contact details, the listings you claim and how they were checked, your changes (kept with what they were before), and promotions you ask for, with how often each was seen and clicked (counts only) and what you paid for it.</li>
              <li>The code to check a claim is sent to the email the listing publishes, and only a scrambled form of it is kept.</li>
              <li>Owners see counts about their listing, such as saves, teams and ratings. Never who.</li>
            </List>
          </Sub>
          <Sub title="If you share your story">
            <List>
              <li>Your story, how you want your name and details shown, and where it may be shared.</li>
              <li>Nothing is shown until you approve the final version, and you can withdraw it at any time. A published story can be seen by anyone.</li>
            </List>
          </Sub>
          <Sub title="If you ask for emails without an account">
            <List>
              <li>
                Your email address, what you asked for (a Start here list, or the weekly email), when you confirmed it, and a
                scrambled form of your network address, used only to stop floods of sign-ups.
              </li>
              <li>Nothing is sent until you confirm from the first email, and every email has a link to stop them.</li>
              <li>
                In a month’s last week, the weekly email has a link to vote for Community’s Choice that works without signing
                in. Your vote is kept with a code for your subscription, not your address.
              </li>
            </List>
          </Sub>
          <Sub title="Connecting with people">
            <List>
              <li>
                The people you connect with, and what you share with them: messages and notes of support, memes, calls you
                book (the time, a note, and the link to the video room), tasks between you and a mentor, and goals you work on
                together. Only the two of you can see these. Your connections can also see when you finish a step on your
                path, in Updates.
              </li>
              <li>
                If you report a message you were sent, a copy of it and your reason, which the team reads to keep Hare World
                safe.
              </li>
              <li>
                Other members see only your public profile: your display name, picture and dream, and your username,
                pronouns, bio and photo if you add them. They see it only if you are discoverable, you are connected, or
                one of you sent the other a request. Never your email address, date of birth or settings.
              </li>
              <li>A profile photo is stored at a web address that is hard to guess. Anyone who has that address can open it.</li>
              <li>
                The people you block, which only you can see. Blocking someone removes your connection and any requests, both
                ways; neither of you can find or see the other, and they aren’t told.
              </li>
              <li>Your notes about people in Hare World, which only you can see.</li>
              <li>
                What you let each person you’re connected to see of your journey (everything, progress only, or nothing),
                and whether you watch their progress. They can see what you share with them; you can change it any time on
                their card.
              </li>
              <li>
                The Collab Groups you join. The members of a group see each other’s display names and icons on the group’s
                page.
              </li>
              <li>
                If you join Relationships (meeting new people): what you’re looking for, the areas of life you choose, and a
                short note, shown only to others who joined it too, with your display name. A match is a friend request they
                can accept or not. People under 18 and people who can’t be found aren’t part of it.
              </li>
            </List>
          </Sub>
          <Sub title="Moments and notes to yourself (Hare World Social)">
            <List>
              <li>
                The photos, videos and captions you choose to save when you finish a task or milestone, and which task or
                milestone each is for. They are private unless you share one: with your people, or with everyone in Hare
                World once someone on the team has looked at it. Moments from a Family account (someone under 18) stay
                private. You can change who sees a moment, or delete it and its photo or video, on your Memories page.
              </li>
              <li>
                Photos and videos are kept in a private store. People who may see a moment get a link that works for an
                hour.
              </li>
              <li>Cheers you give, and reports you make (with your reason), which the team reads to keep Hare World Social safe.</li>
              <li>Notes to your future self and Quick Notes to Self from your Journal, which only you can read.</li>
            </List>
          </Sub>
          <Sub title="Feedback and check-ins">
            <List>
              <li>Your answers to our questions in the app: after setup, and the occasional check-in.</li>
              <li>What you send with &ldquo;Tell us how it&rsquo;s going&rdquo; in the glossary: whether the app is useful to you so far, and what you write. Only the Autinerary team reads it.</li>
              <li>If you opt in to check-in emails or notifications: the last day you opened the app, so we only check in with people who have been away.</li>
              <li>Our feedback form is a Google Form, so your answers to it are stored by Google.</li>
            </List>
          </Sub>
          <Sub title="Your own model, your agents, and what you share">
            <List>
              <li>
                <strong>No-AI mode</strong> (Settings, and offered in setup before your first plan). We keep whether it is
                on with your account, so it holds on every device and in ResourceHub. While it is on, nothing you type or
                have saved is sent to an AI model, ours, another company’s or one on your own device: your plan comes from our
                templates, your journal is saved without an AI reading, ResourceHub matches the words you type, the
                assistant, agents and voice control are off, and the safety check uses word rules only. Turning it on also
                deletes the summary of you kept for matching you with similar people, in both apps, and none is made while
                it is on. What an AI model wrote for you before stays as it is. If we can’t tell whether it is on, we treat
                it as on.
              </li>
              <li>
                <strong>Use my own model.</strong> Which model, and where it runs, are kept in your browser. When it is on, the
                features that support your own model can send requests to that model instead of Google. Our server can still prepare requests and save your plan. This browser setting isn’t shared with ResourceHub. Turn off AI on your account to stop cloud AI in both apps.
              </li>
              <li>
                <strong>Build my training set.</strong> You pick journal entries, notes and steps of your plan. Our server takes
                out names, contact details and places to show you what would be used, and keeps none of the text. When you
                approve them, we keep a record of your approval only: which items (by their codes, not their words), how many,
                which version of the check, and when. The training file and the model tuned from it are made and kept on your
                device, never on our server.
              </li>
              <li>
                <strong>My agents.</strong> The agents you build, and what the six built-in agents will do for you, are kept in
                your browser, not in your account. When an agent runs in the cloud, what you ask it, and the parts of your plan
                and profile you let it see, go through our server to Google’s Gemini. We don’t save the conversation to your
                account or add About me to a custom agent’s request. On your own model, requests go to your device.
              </li>
              <li>
                <strong>Stream</strong> (making sense of a message). What you paste, or a screenshot you add, goes through our
                server to the AI model you chose. We don’t save the words, picture or explanation to your account.
                A cloud provider may retain requests under its terms. Checks can miss details in text. Remove private information
                and crop screenshots before sending. On your own model, what you paste goes to
                your device instead, and a screenshot isn’t sent at all.
              </li>
              <li>
                <strong>The safety check</strong> (on the assistant, agents and Stream;{' '}
                <Link href="/help#ai-safety" className="font-medium text-indigo-800 underline underline-offset-2">how it works</Link>). Before the AI reads what you write,
                our checks try to hide phone numbers, email addresses, ID numbers, passwords and your own address. They can miss things. When the answer
                comes from Gemini, your message is also read by Gemini a second time, to tell real danger from a figure of
                speech, and so is the answer; neither is saved by us. A journal entry is read the same way for signs of danger,
                when Gemini reads it anyway. When the AI runs on your own
                device, the whole check runs there, on your own model, and nothing leaves your device. When you build a training
                set, each item is checked on your device, never by a company. When you share a model you tuned, it first takes a
                safety test on your computer, and only its result (how many answers passed) goes with it. We keep a count of what the check found and what
                it did (for example “personal details hidden” or “crisis lines shown”), to the hour, with the groups you’re in:
                never your words, and not your account.
              </li>
              <li>
                <strong>Groups</strong> (<Link href="/groups" className="font-medium text-indigo-800 underline underline-offset-2">Groups</Link>):
                a student group or a service you join with its code. We keep that you’re a member, and whether you lead it. Its
                leaders can see that you’re a member, with your name, and, in ResourceHub, the general norms on your profile (not your private matching filters), so they
                can vouch for them. They also see the safety check’s counts for the group, week by week: never words, never
                who, only once the group has 10 members, and with counts of 1 or 2 hidden. Your group’s own crisis lines show on
                your crisis card. Leave at any time; deleting your account leaves every group.
              </li>
              <li>
                <strong>Your plan in another language.</strong> If you read the app in a language other than English, the steps and
                tips in your plan go to Google’s Gemini to be translated. We don’t save the translation: it stays in your browser
                until you sign out. With AI turned off, on accounts for people under 18, or with your own model, nothing is sent,
                and the steps AI wrote stay in English.
              </li>
              <li>
                <strong>Tell Autinerary what you need.</strong> What you type goes to Google’s Gemini (or your own model) to set up your
                agents, and is not saved by us.
              </li>
              <li>
                <strong>Sharing a model.</strong> We keep its files (the small part that was tuned) in a private store, its
                name and description, the community tags you pick, the model it starts from, who may see it (everyone, people
                you pick, or anyone with the link), and the results of its checks, linked to your account. Before it is shared:
                your items were reviewed, a check on your device that it doesn’t say them back, and a check of its name and
                description for personal details. Other people see the model, its description, tags and ratings, not who
                shared it.
              </li>
              <li>
                <strong>Sharing an agent.</strong> Its name, purpose, instructions, tags and what it may see, with who may see
                it, checked for personal details and rule-breaking instructions, and then by OpenAI for harmful ones. Other
                people see the agent, not who shared it.
              </li>
              <li>
                <strong>Sharing a pathway</strong> (Path Market). The pathway and the names you credit, which you confirm
                agreed to be named. The team reads it before it is public, and then anyone can see it, with those names.
              </li>
              <li>Ratings you give a shared model or agent are counted, not shown with your name.</li>
              <li>
                Take down anything you shared at any time; deleting your account takes it all down. Someone who already added a
                copy to their device keeps theirs.
              </li>
            </List>
          </Sub>
          <Sub title="How the app is used">
            <p>
              Only if you allow counting, when we ask or in <Link href="/profile/settings#emails" className="font-medium text-indigo-800 underline underline-offset-2">Settings</Link>. Until
              then nothing here is counted, and no ID is made. Your browser sending Do Not Track or Global Privacy Control
              counts as a no. The <Link href="/cookies" className="font-medium text-indigo-800 underline underline-offset-2">cookie policy</Link> lists what is kept, and where.
            </p>
            <List>
              <li>
                When you view the home page, open the sign-up form, create an account, reach each setup step, finish setup,
                and open the app (at most once a day), and which parts of the app you open, such as the calendar or the
                journal (each at most once a day). With each: a random ID kept in your browser, the website that sent
                you, the campaign link you used, if any, and whether it was a phone, a tablet or a computer (from the
                screen size and whether it is a touch screen, nothing else).
              </li>
              <li>
                Which of the optional questions on your Path&apos;s &ldquo;Complete your profile&rdquo; you have answered (not
                the answers), and in the app tour, which of its small tasks you tried or skipped.
              </li>
              <li>
                In &ldquo;Start here&rdquo;: the answers you choose (who you are here for and what you need), which starter
                resources you open, whether you said they were useful, and when you save the path. Your answers are also
                kept in your browser, so setup can start with them, and saved to your account when you save the path.
              </li>
              <li>
                The order of pages you open, by their address only (never what follows a “?”, so never what you searched or a
                link’s code), kept in your browser, and saved with your account when you are signed in, to see where people get
                lost.
              </li>
              <li>We don’t record anything you type in these. Say no later, and what counting kept in your browser is removed.</li>
              {gaEnabled() && (
                <li>
                  If you allow it when asked, Google Analytics gets the same counts, to show us which pages are used. It is
                  off until you say yes, it is not used for ads, and you can change your answer in Settings.
                </li>
              )}
            </List>
            <p>Whatever you choose, we count how much AI processing your account uses, to keep use fair.</p>
          </Sub>
          <Sub title="On your device">
            <p>
              Your browser keeps your settings, unfinished setup answers and similar conveniences, plus the cookies that keep
              you signed in, and your agents, your own model and its settings if you use them. Clearing your browser’s data for
              this site removes them. The <Link href="/cookies" className="font-medium text-indigo-800 underline underline-offset-2">cookie policy</Link> lists each one.
            </p>
          </Sub>
        </Section>

        <Section id="use" title="How we use it">
          <List>
            <li>To build and adapt your plan, and to suggest services, tools and people that fit your goals, norms and location.</li>
            <li>
              To find patterns among people with similar goals and norms, so suggestions get better. For this we turn parts of
              profiles into numerical summaries (called embeddings), stored in our database.
            </li>
            <li>
              To send email: a welcome email when you finish setup, up to three reminders to finish setup if you ask for them (each one lets you wait longer or stop), daily
              reminders at the time you choose if you turn them on, a weekly email with the resources you saved in
              ResourceHub and new picks for you if you turn it on, and a check-in if you opt in. Without an account: a
              Start here list or the weekly email, if you ask and confirm. Each of these emails says who sent it, with our
              mailing address, and has a link to stop them.{SIGNUP ? ' When you press Sign me up, the service you chose sends you its own emails, such as a welcome or a link to confirm.' : ''}
            </li>
            <li>
              To send notifications, only to devices you turn them on for: one when you turn them on, and a check-in if you
              haven’t opened Autinerary for two weeks. Turn them off in Settings, or in your browser.
            </li>
            <li>To find out where people get stuck and fix it. These reports show totals only, and leave out any group smaller than five people.</li>
            <li>To keep Autinerary safe: moderating community posts, preventing abuse, and limiting very heavy use.</li>
            <li>
              To keep ratings honest: each month, a service’s ratings decide whether it is warned, on probation or hidden, as the{' '}
              <Link href="/terms#ratings" className="font-medium text-indigo-800 underline underline-offset-2">Terms</Link> say. The
              ratings are counted, not who gave them.
            </li>
          </List>
          {SPONSORED ? (
            <p>
              We don’t sell, rent or trade your information, and we don’t use it to train AI models. We show sponsored listings, labelled “Sponsored”,
              chosen only by what you are looking at (what you searched, the Tidbit you are reading, or the step of your plan) and, in a search, the province you
              search in. When one is on your screen or you click it, we count it once a day under a key made from your account (or, signed out, your internet
              address and browser) that changes every day and can’t be turned back into you. The business sees totals only. If you pay for Autinerary, or have
              free access through an organization, you see none.
            </p>
          ) : (
            <p>We don’t sell, rent or trade your information, and we don’t show ads. We don’t use your information to train AI models.</p>
          )}
        </Section>

        <Section id="others" title="Who else handles it">
          <p>These companies run parts of Autinerary for us. Each gets only what it needs for its part.</p>
          <ul className="mt-2 divide-y divide-slate-200 border-y border-slate-200">
            {PROVIDERS.map((p) => (
              <li key={p.name} className="py-3">
                <p className="font-semibold text-slate-900">{p.name}</p>
                <p>{p.does}.</p>
                <p>
                  <span className="font-medium text-slate-900">Receives:</span> {p.gets}.
                </p>
              </li>
            ))}
          </ul>
          <p>If a parent or legal guardian manages your account, they can see it. We may also share information when the law requires it, or to protect someone’s safety.</p>
        </Section>

        <Section id="where" title="Where it is stored">
          <p>
            Our database is in Ohio, United States. Gemini requests use a US Google Cloud endpoint. This does not mean all data stays there.
            Providers can process information outside your country, where different laws and government access rules may apply.
            For questions about international transfers, safeguards, privacy rights or provider retention, contact {mail}.
          </p>
        </Section>

        <Section id="keep" title="How long we keep it">
          <List>
            <li>While your account is open.</li>
            <li>
              Deleting your account on Your profile removes your account and linked records from the active service, including private norms and stories. Resources you suggested for ResourceHub stay without your name. Copies in backups may remain until the host’s retention period ends.
            </li>
            <li>
              If you ask us by email to delete your account, we delete it and the information linked to it within 30 days.
            </li>
            <li>Either way, we keep anything the law requires us to keep. Totals already in our reports, which do not identify anyone, stay.</li>
            <li>
              The companies that host Autinerary keep short-term logs of the requests made to it, which include your IP
              address, to keep it working and secure. Their retention schedules can vary by provider and service.
            </li>
          </List>
        </Section>

        <Section id="choices" title="Your choices and rights">
          <List>
            <li>Skip any optional question, and change your answers later in Settings.</li>
            <li>In Settings you can download a copy of your plan and progress, or erase them.</li>
            <li>Turn emails off from any reminder or check-in email, or in Settings. Stop texts by replying STOP, or in Settings. Turn notifications off in Settings, or in your browser.</li>
            <li>
              On Your profile you can pause your account (we send you nothing and nobody can find you in search until you
              resume), or delete it.
            </li>
            <li>
              To see, correct or delete anything else, or if you can’t delete your account yourself, email {mail}. We will reply
              within 30 days. <Link href="/delete-my-data" className="font-medium text-indigo-800 underline underline-offset-2">Delete my data</Link> says how, with or without an account.
            </li>
            <li>Change your answer about counting at any time with “Cookie settings”, at the bottom of every page.</li>
            <li>You can withdraw your consent for optional information at any time.</li>
            <li>Turn on No-AI mode in Settings at any time, so that nothing you type or have saved goes to an AI model.</li>
            <li>
              Depending on where you live, you may also have rights to object to or restrict processing, request a portable copy, or contact your local data protection authority directly. In Canada, protections may include the Personal Information Protection and Electronic Documents Act (PIPEDA). You can contact the Office of the Privacy Commissioner of Canada or your provincial commissioner.
            </li>
          </List>
        </Section>

        <Section id="children" title="People under 18">
          <p>
            You must be 18 or older to make your own account. A parent or legal guardian can add someone under 18 from their
            own Family page, and manages that account. If we learn that someone under 18 made an account themselves, we will
            close it.
          </p>
          <p>
            We turn Gemini answers off on accounts for people under 18. They can use templates and save their journal without an AI reading. Public crisis support is available without AI. A parent using AI on their own account to plan for a child should avoid identifying details about that child.
          </p>
        </Section>

        <Section id="security" title="Keeping it safe">
          <List>
            <li>Connections to Autinerary are encrypted.</li>
            <li>Our database only lets each person read their own private information, and only team members who run the service can access it.</li>
            <li>No system is perfectly secure. If a breach puts you at risk, we will tell you, and the Privacy Commissioner, as the law requires.</li>
          </List>
        </Section>

        <Section id="changes" title="Changes">
          <p>
            Autinerary is in beta, and this page will change as it does. We will update the date at the top, and tell you by
            email or in the app before any significant change.
          </p>
        </Section>

        <Section id="contact" title="Contact">
          <p>
            Questions or requests about your information: {mail}. Autinerary Corp., Ontario, Canada:{' '}
            <Link href="/about" className="font-medium text-indigo-800 underline underline-offset-2">our address and how to reach us</Link>.
          </p>
        </Section>

        <p className="mt-10 text-sm">
          <Link href="/" className="font-medium text-indigo-800 underline underline-offset-2">Back to Autinerary</Link>
        </p>
      </article>
    </div>
  )
}
