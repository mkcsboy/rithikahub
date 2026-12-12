# RithikaHub: Requirements

Business management web app for multi-branch service centres.
**Goal:** no customer file gets forgotten and no rupee goes missing.

> Items marked **[CONFIRM]** are assumptions. Check them before building the related step.

## 1. Tech and ground rules

- Next.js (TypeScript), mobile first
- Supabase: database, authentication, staff photos. Free plan keeps no backups, so the app saves all tables to R2 every night (see 3.8); `npm run backup` makes a copy on the computer at any time
- Cloudflare R2 (private bucket): customer document copies; photos are made smaller before upload. The app refuses new copies past 9 GB stored, inside the free 10 GB
- No paid Cloudflare plan: stay on Workers Free, which stops with an error at its limit instead of charging. Pages are not fetched ahead of a click
- Hosting: Cloudflare
- Currency INR; timezone Asia/Kolkata
- English interface, with text kept in one place so other languages can be added
- Permissions are enforced in the database (Row Level Security), not only on screen
- Money records are never deleted. Every change keeps the old value, who changed it, when and why (see 3.5 for who can change)
- A ticket can be created in under one minute

## 2. Roles

| Area | Staff | Branch manager | Owner |
|---|---|---|---|
| Tickets and payments | Create and update in own branches | All in own branches | All branches |
| Counter sales and wallet history | Enter and update in own branches | Enter and update in own branches | All branches |
| Daily closing | Enter counted cash | Verify | See all and mismatches |
| Expenses | Enter (no approval) | Enter (no approval) | See all; own expense entry (details later) |
| Wallets (create) | No | No | Add and edit, per branch |
| Attendance | Own only | Own branch, correct with reason | All, with history |
| Own staff profile | View; edit name, phone, emergency contact, photo | Same | Same |
| Other staff profiles | View name, designation, branch, photo in own branches | View and edit name, phone, email, emergency contact, photo in own branches | Add, edit, deactivate, see salary |
| Leave | Apply | Recommend | Approve |
| Services | View | Add and edit | Add, edit, disable |
| Branches and rules | View own | View own | Add, edit, disable |

- Login is by email and password. The owner can give a staff member or manager a new password.
- Each shop has one manager login, the shop's portal, used on the shop computer. Managers do not mark attendance, apply for leave or get a salary in the app, and are not on attendance lists. The attendance, leave and salary rows above are for staff.
- A staff member can belong to more than one branch. There can be several owners.
- A ticket is visible to all staff in its branch, so a colleague can take it over.
- If a branch has no manager, the owner does the manager's tasks.
- Customers have no login, no page of their own, and the app sends them no messages.

## 3. Features

### 3.1 Staff management
- Profile: name, photo, email, phone, emergency contact, branches, designation, role, joining date, shift, staff code, salary details (owner only)
- No staff ID proof documents are uploaded or stored
- The app generates a staff ID card with photo and staff code; its QR code is added with attendance
- Performance: tickets handled, pending and overdue; cash mismatches on days they closed
- Performance is on the staff profile, for the owner and the manager of that staff member. Tickets count for whoever handles them now; cancelled and rejected are left out. Mismatches cover the last 30 days
- Deactivating a staff member blocks login and keeps their history

### 3.2 Services
- Added by the manager or owner in the app; nothing is hardcoded
- One list shared by all branches; changes are logged
- Name, category, actual cost (what the company pays to do the service), required documents (optional), expected days, renewal period (optional)
- A ticket keeps the cost that applied when it was created
- One service name can have several kinds of work (the category); only the pair must be unique
- A service has a usual cost (deduction) and customer price; both may be blank. Staff may change both on a day book sale or a new ticket. The change stays on that entry; the service list is not changed, and the owner sees when the deduction differs from the usual
- A day book sale has a quantity; the usual amounts are multiplied by it
- Counter items (xerox, print, etc.) are in the same list under their own category, with cost and expected days optional **[CONFIRM]**
- The owner marks each service as a quick sale or as needing a ticket. A ticket service cannot also be sold in the day book

### 3.3 Tickets
- Find or add a customer by mobile number, pick a service, tick off documents, upload photos, record consent and payment
- Ticket number includes the branch code
- Document copies (photo or PDF, up to 8 MB) are uploaded only after consent is recorded. A wrong copy is hidden, with a reason
- The manager and owner see who opened each copy
- Statuses: New, Documents pending, In progress, Submitted to office, Ready, Delivered, Cancelled, Rejected
- Every status change records who and when
- Follow-up list: overdue, missing documents, stuck at office (more than 7 days **[CONFIRM]**)
- A ticket cannot be marked Delivered while money is due
- Cancelling or rejecting needs a reason

### 3.4 Customer tracking and WhatsApp
Dropped by the owner (December 2026): no customer page, tracking link or WhatsApp button. Staff phone the customer themselves. Document copies are uploaded by staff only.

### 3.5 Money (staff and manager accounting)

Owner accounting follows the owner's own method and will be defined later.

**Ticket payments**
- Payments by cash or UPI, full or part
- When starting a ticket, staff enter the total amount charged to the customer and the amount received now
- The ledger fills from the ticket and shows:
  - **Collected amount:** money received from the customer
  - **Service amount:** actual cost paid by the company
  - **Revenue amount:** total charged - service amount
  - **Pending due:** total charged - collected amount
- Example: charged 500, collected 500, service amount 350, revenue 150
- Revenue with a pending due is shown as not yet fully received
- A charge below the actual cost is flagged
- Pending dues list
- Customer cash adds to counter cash; GPay/QR does not
- The government fee is paid from a wallet, so it does not change counter cash
- Refunds: only for cancelled or rejected tickets, by the manager or owner, with a reason

**Counter sales (replaces the handwritten daily book)**
- Each entry: item, amount, cash or GPay/QR. Entered as it happens or later
- A sale's shop income is the amount minus the service cost at that moment
- Items include xerox, print, colour print, lamination, spiral binding, scan, PVC card, photo, DTP and online services
- GPay/QR amounts count in sales totals (branch and owner dashboards) but not in counter cash

**Money transfer** (example: 5500 + 60)
- The amount and the charge are each paid by cash or GPay/QR, in any combination
- Only the cash parts count in the drawer: 5,560 if both are cash, 5,500 if the charge is by QR
- Shop income = extra charge / 3 = 20; the portal's share is the other 40
- Rounding when the charge does not divide by 3: exact paise, so 50 / 3 = 16.67 **[CONFIRM]**

**Hand cash** (cash given to a customer through AEPS or QR, example: 100 + 10)
- Counter cash goes down by 100
- The charge (10) is fully shop income. It adds to counter cash only if paid in cash

**Recharge**
- No commission

**Wallets**
- The owner adds wallets per branch (money transfer, AEPS, government services and others)
- Managers and staff type each wallet's balance at the start and at the end of the day. Sales do not change balances one by one
- The day's change and a low-balance warning are shown
- A top-up paid from counter cash is entered as cash going out

**Expenses**
- Staff or manager enter them directly; counter cash goes down at once; no approval
- Shop expenses reduce only the drawer, not the owner's net (see 3.7)

**Daily closing per branch**
- Opening cash is a fixed amount for each branch, the same every day; it can differ between branches. The owner sets it **[CONFIRM]**
- Expected cash = opening cash + cash received - hand cash given - cash expenses - cash refunds (if allowed) - cash already handed to the owner
- Staff enter counted cash; differences are flagged and need a note
- The closing screen shows two amounts: cash to hand to the owner, and cash that stays in the drawer (the opening amount)
- Hand to owner = counted cash - opening cash **[CONFIRM]**
- The app records the amount handed over and who handed it

- An entry added after closing changes the expected cash; the closing is flagged to be counted again

**Corrections**
- Entries are not edited. A wrong one is cancelled with a reason and entered again
- Within 24 hours of an entry, anyone in the branch can cancel it; after that only the manager or owner
- Staff can add entries for today and yesterday; older days need the manager or owner **[CONFIRM]**

### 3.6 Attendance and leave
- Shop screen shows a branch QR code that changes every 60 seconds
- Staff scan from their registered phone; location is checked
- The shop screen is a device signed in as the manager or owner. A code stays valid for 60 to 120 seconds
- The code works only while the shop screen is open; closing it stops the code at once or within 2 minutes
- Only staff check in and out, and only staff apply for leave
- The first phone a person uses becomes theirs; the manager or owner can reset it (logged)
- The owner sets each shop's location and distance (default 100 m). One check-in and one check-out a day
- Check-in and check-out use server time
- Shift timings, grace period, weekly offs and holidays are configurable
- Late: after the shift start plus the branch's grace period (default 10 minutes). One weekly off day per person; one holiday list for all branches
- Corrections: the manager for own-branch staff (not their own day), the owner for anyone
- Present, late, absent and on-leave view
- Manual correction requires a reason and is logged
- Leave request, recommendation, approval and balance
- One kind of leave, 12 days per calendar year for everyone (the owner can change the number); unused days are not carried over
- Weekly offs and holidays are not counted. Waiting requests count against the balance, and nobody can go over it
- Leave can be applied for up to 7 days back; each year needs its own request
- The manager recommends; only the owner approves or rejects (rejecting needs a reason), with or without a recommendation
- Staff can cancel a waiting request, or an approved one that has not started; the owner can cancel any

### 3.7 Owner dashboard
- Switch between one branch and all branches
- Today: collected amount, service amount, revenue amount, expenses, net (revenue - the owner's own expenses)
- Overdue files, dues, cash mismatches, low wallets
- Attendance today; pending leave approvals
- Charts: revenue and expense over time, earnings by service, branch ranking
- Renewal reminder list
- The owner can record an expense with branch, amount and purpose (details with owner accounting)
- Only the owner sees the dashboard
- A ticket's revenue (charge minus service cost) and service amount count on the day the ticket is created, and are marked while money is due. Cancelled and rejected tickets are taken out, so an earlier day can change
- Revenue = ticket revenue + day book income (counter sales minus service cost, one third of money transfer charges, hand cash charges)
- Collected = ticket money (minus refunds) + counter sales + charges. The amount a customer transfers or recharges is left out
- Overdue files and dues are all that stand now; cash mismatches cover the last 30 days
- An owner expense does not reduce a drawer; it only reduces net, and can be for one branch or general. It is typed in, or picked from a shop expense (only once). Salaries are not taken from net for now
- Renewal reminders show from 30 days before the due date, counted from delivery
- A renewal stays listed until the customer gets a new ticket for the same service
- Charts cover the last 7 or 30 days. Branches are ranked by net; general expenses count only for all branches together

### 3.8 Daily report and backup
- WhatsApp report to the owners (through CallMeBot, free): sent at 10:30 pm if every shop has closed the day, else at 11 pm naming the open shops. Once a day
- Each owner saves their own CallMeBot key on the Change password page
- At 2:00 am all tables are saved to R2; the last 30 nights are kept. Photos and document copies are not in it

## 4. Security and privacy

- Never store customer OTPs or government portal passwords
- Mask Aadhaar and other ID numbers; do not store full numbers as text
- Documents are private: each opening is checked and then sent by the app; the file store has no public address
- Log who views or downloads ID documents
- Record customer consent. Delete document copy files 45 days after the ticket is delivered, cancelled or rejected
- All other records (tickets, history, view log, money, day closings) are kept for ever
- Have an experienced developer review security and data protection duties before using real data

## 5. Build order

Finish and test each step before starting the next. Steps 2 and 3 were swapped so the daily book comes first **[CONFIRM]**.

| Step | Build | Done when |
|---|---|---|
| 1 | Logins, branches, staff profiles, services | Each role sees only what section 2 allows |
| 2 | Counter sales, wallets, expenses, daily closing | A test day's cash matches by hand calculation |
| 3 | Tickets, documents, payments, dues | A ticket goes from New to Delivered |
| 4 | QR attendance and leave | An old QR or wrong location is rejected |
| 5 | Owner dashboard, owner accounting, renewals, branch comparison | Totals match the underlying records |

**Not in scope now:** payroll, AI chatbot, online payment gateway, native mobile app.

## 6. Setup data (entered in the app, not hardcoded)

The owner adds branches (name and code). The manager or owner adds services. The service names below are examples only.

**Shops:**

| Shop | Code | Phone |
|---|---|---|
| Pattur | PTR | 9514474999 |
| Paraniputhur | PPR | 8148881917 |
| Kovur | KVR | 8248383338 |
| Madhanandhapuram (was Mugalivakkam) | MDP | 7305758588 |

Each shop has its map point and a 100 m check-in distance.

**Example services:**

1. PAN card
2. Passport application
3. Aadhaar-related assistance
4. Voter ID
5. Driving licence
6. Vehicle PUC
7. Vehicle insurance
8. Income certificate
9. Community certificate
10. Residence certificate
11. Birth or death certificate
12. Ration card
13. GST registration
14. MSME (Udyam) registration
15. Food licence (FSSAI)
16. Income tax return filing
17. Bill payments
18. PF claim and PF balance

For testing, use any dummy cost, an empty checklist and 7 expected days.

## 7. Open questions

1. How many staff?
2. How does the rest of the owner's own accounting work? (Built so far: owner expenses and net. Salaries are not taken from net.)
