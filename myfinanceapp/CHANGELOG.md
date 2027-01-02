# Changelog

## 2.82.0

**What changes for you**
- **Caisse d'Épargne's CSV file can be imported.** On Import bank statement, choose the file you download from the bank's website ("operations_…csv"): it is recognised, with no columns to choose. Before, it was refused with "No dated lines in this statement". The monthly PDF still works too, and also gives the balances
- **Mark as checked asks for the balance when the file doesn't give it**, as with this one. Type what your bank shows that day, and the app says whether it agrees. Before, it was saved as 0, which looked like a huge difference
- The bank shows a deferred card as one line for all its purchases, called "Total of the card payments". If you already entered the purchases one by one, ignore that line instead of adding it

## 2.81.0

**What changes for you**
- **Import bank statement now says where an older difference comes from.** It compares from the day after your last good check, so a line added later with an older date was never looked at: every line was found, the balance was wrong, and the page only said to check the opening balance. It now looks back through the rest of the statement and names the line, with a button to open or delete it. When the same amount is there twice, it shows both, so you can keep the right one
- **Compare from…** under it compares the whole statement again, from its first day
- If the difference is older than the statement, or part of it can't be explained, the page says how much
- **A warning when you add a line to a period already checked.** If the account agreed with the bank on a later day, the add window says so: the line may already be there under another name. For a transfer, both accounts are looked at. It is only a reminder: you can still add the line

## 2.80.0

**What changes for you**
- **A new dashboard, about the month you are in.** The first thing you see is what is left in this month's budgets, and how much that makes a day until the end of the month, once the bills are paid
- **What needs you, in colour beside it.** A budget that is over, one going too fast, phone payments to check, last month to close. Click one to go there. When nothing needs you, it says so
- **On the 31st you will have about…** What is in your bank accounts and cash today, plus the salaries still to come, minus the bills still to come and your budgets. Savings and investments are not in it, and money you still plan to invest or move to savings is not taken off. Spending in a category without a monthly budget can't be guessed either, only its bills
- **The month as a dial.** Each bill to come stands on its day, longer when it is bigger, and the salaries are in green. A bill or a salary that should be there by now is marked "not seen yet"
- **Salaries are expected from your last three months.** If one has changed too much to guess, it is left out and the page says so. One-off money is never guessed
- **"On track to save"** replaces "Saved" until the salaries are in
- **Add it and Not a bill** are now behind "Open the bills list" under the dial
- **Your dashboard layout starts again, once.** What you own, accounts, investments, savings goals, the forecast and the 6-month chart are hidden to begin with. Edit dashboard brings back the ones you want, in your order
- Changing a budget, a loan or an account now updates the dashboard straight away, like adding a line does
- Earlier months show their totals and budgets, without the dial. The dashboard no longer compares with the month before; Reports still does

## 2.79.0

**What changes for you**
- **Add it, on Bills coming up.** Each bill due this month has an Add it button on the dashboard. It opens the add window filled in from the last time you paid that bill: account, amount, category, owner and tags. Check it, then add it, and the bill leaves this month's list. The date is today, or the bill's usual day when that day has passed. On a loan it opens the monthly payment, so what you owe goes down too. A bill due next month gets its button when that month starts
- **Last line entered.** Under "Left in this month's budgets" on the dashboard, and under "Left this month" on Budgets, you see when a line was last typed in: "Last line entered 3 days ago, on 21 December". It is the day you entered it, not the day of the purchase, so you know whether the figure is up to date. Lines from both of you and accepted phone payments count; investment trades don't
- Deleting a line now updates the dashboard and the budgets straight away. They could show the old figures for a few minutes

## 2.78.0

**What changes for you**
- **Search on Transactions.** One box above the list finds a shop, a note or an amount while you type, and the totals follow. `12` finds everything from 12.00 to 12.99, `12.50` or `12,50` exactly that. Accents and capitals don't matter, and it works together with the filters
- **Add again.** Open a line and press Add again: the add window opens with the same shop, category, account, owner, tags and amount, dated today. Change what is different, then add it. For spending, income and transfers
- **Accept several phone payments at once.** Tick the ones you want on Phone payments, then press Accept at the bottom. A payment with something still to choose can't be ticked: use Modify. If one can't be added, you are told which and why
- **Monthly investment goals**: the window could show an investment account and still ask you to choose one. It now shows what is really chosen

## 2.77.1

**What changes for you**
- **The buttons stay in view when you add or edit a line.** With everything filled in, the window is taller than the screen and you had to scroll down to press Add transaction. Investment purchases, sales, dividends and fees too
- **Debts › Paid from** shows the account's name, then its bank. It used to show the bank and the kind of account
- **In and out, last 6 months** on the dashboard shows real amounts beside the chart, even when they are small. It used to round everything under 1,000 to "0k" or "1k"
- **Security › Phone access** now says what a phone key can do: read, send the payments the phone saw, and review them. It still said "only read"
- **Notifications › Payments seen by the phones** now says the payments wait on Phone payments until you accept them
- The button on the "No such page" and error screens is readable in the light theme

## 2.77.0

**What changes for you**
- **Adding a line is faster: the shop fills in the rest.** Pick or type a shop you already use and the category chooses itself, when at least 3 earlier lines were nearly always filed there. A small note says it was suggested from history. If you choose a category yourself, it stays. The same goes for a line you add from a bank statement
- **The account fills in too**, with the last one used for that shop ("Last used for…"), but only while no account is chosen
- **After you press Add transaction, the cursor goes back to Amount**, ready for the next line
- **Two arrows beside the date** go one day back or forward
- **The shops you used lately come first** in the Recipient list, the latest on top. The others follow by name. The recipient filter on Transactions uses the same order
- **"Maybe already added"** shows under the amount when a line with the same amount is already there on that day and account, for example from Phone payments. It is only a reminder: you can still add the line
- **Suggest category** now says so when nothing has been filed for a shop yet, instead of doing nothing

## 2.76.1

**What changes for you**
- **Nothing to see: this is a tidy-up.** Code nobody used any more was removed (old repair routes, unused lookups, a pending-transaction option nobody could reach, unused form checks), and a few figures are now worked out in one place instead of several
- Net worth on the dashboard and in Reports now comes from the same calculation as its change and trend, so they cannot disagree. On your real figures the difference is under half a cent
- If anything looks different from 2.76.0, tell me: the clean-up is in separate steps that can each be undone (see `CLEANUP_2026-12.md`)

## 2.76.0

**What changes for you**
- **A shop paying you back is now a refund on Phone payments.** "Received NOK790.00 (€72.91) from Norwegian…" used to be "Not understood". It now shows as a refund, with the expense it pays back
- When one of your expenses at that shop was paid that amount, the card names it and **Accept** records the refund on it (it takes the expense's category and owner). For a partial refund, or when several expenses could fit, use **Modify**: the refund window opens with the shop's expense already chosen when there is only one
- Only expenses of the last 120 days with enough left to refund are offered
- Trade Republic's newer wording of transfers ("You have received €15,000.00 from…", with the € first) is read again instead of "Not understood"

## 2.75.2

**What changes for you**
- **Phone payments no longer fill up with adverts and card notices.** Trade Republic's offers ("2.75 % interest", "Get up to 500 € in stocks"…), "Card ready to use", "Card verification", and Samsung Wallet's own messages ("You earned 40 points", "Installing…", "Card activated") are not collected any more
- **Samsung Wallet's copy of a card payment is no longer a second line to review.** When Trade Republic reported the same payment, the two are one card on Phone payments, as with Google Wallet. A Samsung Wallet payment Trade Republic never reported still waits for review
- Nothing already collected changes

## 2.75.1

**What changes for you**
- **Debts in past months are shown again.** Net worth history, and "What you own" in Review, showed no debt for the months before a loan was typed into the app. A loan now counts from its first instalment date or first recorded payment, even if you typed it in later, so net worth for those months is lower than before
- Review › Loans no longer says money is "still owed" on a loan you deleted
- **Debt is counted the same way everywhere**: a loan payment with its interest, the part that pays the loan back and any extra payment. Overview, Monthly summary, Money flow, Tag reports and the dashboard now show one "Debt (with loans paid back)" line, as Spending trends and Review already did. Income, expenses and savings totals do not change
- Spending trends and Monthly summary list every category, not only eight
- Spending trends says how much of a month's total is **loan money paid back**, which is why it can be higher than "Money out" in Review
- Long lists in Reports are shown in full, instead of inside a small box you had to scroll
- The label on the Money flow drawing is no longer cut off, and the Reports tabs go onto a second line in a narrower window

## 2.75.0

**What changes for you**
- **Bills coming up: press ✕ on a line that is not a bill.** It leaves the list and the 30-day total, for everyone in the household
- Changed your mind? Open **Hidden, not bills** at the bottom of the card and press **Restore**
- The forecast and Reports › Review stop treating it as a bill too. What you paid still counts as ordinary spending, and no transaction changes
- Loans have no ✕: their line comes from the loan's settings on the Debts page

## 2.74.0

**What changes for you**
- **Import bank statement reads Trade Republic statements in German** ("Kontoauszug"), not only in French. Choose the PDF from the Trade Republic app as usual: card payments, interest, transfers and savings plan purchases are recognised the same way
- As with the French statement, a file whose lines do not add up to its balances is refused rather than read wrongly

## 2.73.0

**What changes for you**
- **Dividends on a Trade Republic statement are recognised.** The bank only writes "Cash Dividend for ISIN FR0000121014"; the statement page now adds the name of your security (": LVMH MOET HENNESSY"), found from the ISIN saved on it
- **Add** on such a dividend opens **Investment: dividend** with the account, the security, the amount and the shares you held that day already filled in. The tax taken on a dividend shows the security's name too
- **Holdings page: a search box** next to the owner and account filters. Type part of a name, a symbol or an ISIN (spaces don't matter) to find a holding, including one you have sold. It searches the Securities tab too
- **Adding a holding: find the security by its ISIN.** The window has a search box above the security list (name, symbol or ISIN), and each security shows its ISIN. It says whether the security is already in your list; when only one matches, it is chosen for you
- **Adding a security whose ISIN is already in your list** now warns you, with the name of the one you have, so the same share is not added twice

## 2.72.2

**What changes for you**
- **Adding money that came back from another of your accounts** (for example from the Import bank statement page) now reads the right way round: **From account**, the account the money came from, and **To account**, the account the money arrived on. The text under From account still said "The money arrived on this account". The transfer itself was always recorded correctly

## 2.72.1

**What changes for you**
- **Adding money that came back from another of your accounts** (for example from the Import bank statement page) no longer says "The account the money leaves" under Account: it now says "The account the money arrived on", next to "From account". The transfer itself was already recorded the right way round

## 2.72.0

**What changes for you**
- **Link works from both sides on the Import bank statement page.** A line under "In the app, not on the statement" now has a **Link** button: it lists the bank lines not matched yet, a week either side, the closest amount first, with a search box
- **A bank line entered on the wrong account is pointed out.** When a line of the statement is missing from the account you are checking but the app has the same amount, a few days apart, on another of your accounts, it says so: "Probably entered on Main Checking K: 14 Sep, Brussels Airlines". **Open it** opens that line, so you can change its account; then click **Compare again**
- Transfers and investment trades are never pointed out this way: they belong on two accounts

## 2.71.0

**What changes for you**
- **Bank statements now recognise transfers with your own accounts.** When a line names an account whose last digits you typed on the Accounts page, the statement page says so: "A transfer to your account Revolut EUR"
- **Add** on such a line opens a **transfer** between the two accounts, in the right direction, instead of an expense or income
- Money sent to one of your accounts and back the same day now names that account, rather than "the same person"
- This works with **Trade Republic** statements, which show the other account's number (IBAN). For a French account, type the last 4 digits of the account number, not of the IBAN: the IBAN ends with a 2-digit key
- Caisse d'Épargne and Revolut statements do not show the other account's number, so their lines are not recognised this way

## 2.70.0

**What changes for you**
- **The Accounts page shows when each account was last checked**, in a new **Last checked** column: the date of the last balance check that agreed with your bank, from **Check balance** or from a bank statement you marked as checked. "Never" means no check has agreed yet
- A check that found a difference does not count: the date stays on the last one that agreed
- On a phone, the same date is in the account's details

## 2.69.0

**What changes for you**
- **Two new optional fields in the account window** (Accounts page, edit an account), with the last 4 digits your bank or Google Wallet shows, like ••9786:
  - **Account number ending**: the last 4 digits of the account number
  - **Card endings**: the last 4 digits of each card that pays from this account, separated by commas
- **Phone payments** made with a card you listed go to its account, without guessing
- **Bank statements** (Caisse d'Épargne): an account whose number ending you typed is recognised straight away
- The same digits cannot be on two accounts: the window says which account already has them
- **No account number is kept in full any more.** When you choose an account on the statement page, the app remembers only its last 4 digits. Numbers it had saved in full before are shortened when you install this version

## 2.68.2

**What changes for you**
- **Paying abroad no longer gives two cards** on the Phone payments page. Google Wallet only gives the amount in the local currency (for example NOK 255.00) and writes the shop differently ("MCDTROMSO" against "McDonald's"). The app now recognises it as the same payment as Trade Republic's. It keeps Trade Republic's card, which has the amount in euros
- That card also takes your card number from Google Wallet, so the account you paired with the card is suggested
- **When Google Wallet shows a notification again**, it no longer adds a second card for the same payment
- Cards already on the page do not change: skip the extra ones

## 2.68.1

**What changes for you**
- **Everything about investing is one choice in the add window.** In the Category list, the first entry is now **"Investment: buy, sell, dividend, fee"** (it was "Investment trade", at the bottom of the list). Its **Type** offers Buy, Sell, Dividend and the new **Account fee**. A purchase or sale still has its own Fees field
- **Account fee** is for a fee the account charges on its own (custody or yearly management fees). Choose the investment account and the amount; the app puts the line on the bank account the money leaves from, under **Investments › Account Fees**. It shows in that investment account's history, and Reports › Investments counts it with the trading fees and in the yearly return
- Choosing **Investment Income** or **Investments** as a category now says where a purchase, sale, dividend or fee goes, with a link that opens it

**Behind the scenes**
- If Investments › Account Fees was deleted, recording a fee adds it back

## 2.68.0

**What changes for you**
- **An investment account's history.** On the Transactions page, choosing an investment account (CTO, PEA…) now lists its purchases, sales and dividends. Before, the list was empty, because their money goes through the bank account linked to it
- **Selling, dividends and fees are easier to find.** Each holding on the Holdings page has a new button ⇄ "Record a purchase, sale or dividend": it opens the add window on that holding, where **Type** offers Buy, Sell or Dividend. A purchase or sale has its own Fees field
- **Fees the account charges on its own** (custody or yearly management fees): add a line under the new category **Investments › Account Fees**, on the account the fee was taken from. Reports › Investments counts it with the trading fees, and in the yearly return
- **Closing the month:** "I've checked it" is now offered on every account, not only on the ones checked by hand. Importing the bank statement still works too
- **What is left to check** shows on the dashboard straight away: the card says, for example, "10 accounts and 3 people left", and stays open until someone starts on it

**Behind the scenes**
- The new category Investments › Account Fees is added by itself when the add-on starts
- Matching a bank statement still compares only the lines booked on that account

## 2.67.0

**What changes for you**
- **Usual or exceptional spending.** When you add or change an expense, a new choice "What was it for?" says whether it was your usual spending, a **Holiday**, or something for **Friends & family**. It still counts as spending and in its budget, but it shows apart:
  - each budget card says how much of it was usual, holiday, or friends & family
  - the dashboard shows "Exceptional" this month, next to "Spent"
  - Reports › Review splits the month's money out the same way
  - on the Transactions page, tick several lines and choose "or mark them as" to mark a whole trip at once. The filters also have "What it was for"
- **Click a budget** on the Budgets page to see the exact lines it counts for this month (or this year, for a yearly budget)
- **Filtering on "Debt"** on the Transactions page shows your loan payments again
- **Money lent to you** (like the car loan from family): "Turn into: Loan received" is now offered on any money that came in, whatever its category. The person who lent it stays its recipient
- **Notes** can be changed right where you see them, without opening the whole line: on the Transactions page (every line, loan payments too), on the Debts page's payments, and on the bank statement page. The add window calls it "Note" too
- **Phone payments** shows only what is left to review, and what you skipped (in case you want it back)
- **On the phone app** (once its next version is installed): a card on Home says how many payments are waiting, and each can be accepted as suggested, marked already entered, or skipped. Anything still to choose is finished on the website

**Behind the scenes**
- The database gets one new column for "What was it for?"; it is added by itself when the add-on starts
- The phone's access key may now accept, skip or mark "already entered" a payment waiting for review, and still nothing else
- Changing only a loan payment's note no longer records the payment again

## 2.66.0

**What changes for you**
- Reports opens faster: the Review no longer waits for the Overview's figures to load first
- In Settings, "saved" and error messages now pop up in the corner, like everywhere else in the app
- When you add a debt, "Paid from" now says it must be filled in and asks for it before saving. Before, it said "optional" and then failed with a technical message

**Behind the scenes**
- Every part of a screen now says exactly what it needs from its page, and the windows of Settings, Security, Backup, Categories, Debts and Accounts each keep their own form and saving. Mistakes between the parts are now caught before a release, not by you
- New automatic checks for adding a debt, a currency and a category, and for the Overview and Tag reports

## 2.65.0

**What changes for you**
- On Work hours, deleting a work profile asks in the same window as everywhere else

**Behind the scenes**
- The other big screens (Dashboard, Budgets, Work hours, Savings goals, Recipients, Notifications and Phone payments) are split into smaller parts, so they are easier to look after
- The windows of the savings goals each keep their own form, which makes them safer to change

## 2.64.0

**What changes for you**
- Reports loads only the tab you are looking at, so the other tabs no longer slow it down. A tab you leave goes back to its usual period when you come back
- On the Accounts page, banks and owners are added and renamed in the same simple window

**Behind the scenes**
- The biggest screens (the add window, Transactions, Accounts, Reports and its Review) are split into smaller parts, so they are easier to look after

## 2.63.0

**What changes for you**
- Every "Delete this…?" window now looks the same, and says in one sentence what will be deleted and what stays
- The charts in Reports › Investments follow the light or dark theme like the other charts

**Behind the scenes**
- The lists of accounts, owners and currencies are read the same way on every page, and the chart colours live in one place

## 2.62.0

**Behind the scenes**
- The styles of the app are now kept in one place instead of two, and styles left over from the old look are gone. Nothing changes on screen

## 2.61.0

**Behind the scenes**
- The upgrades written for databases from before version 2.48.0 are gone. Your data is already past them, so nothing changes on screen
- A backup made before version 2.48.0 can no longer be uploaded or restored. MyFinance now says so plainly instead of failing halfway

## 2.60.0

**Behind the scenes**
- The code that reads and saves your data is now split by area (accounts, transactions, debts, investments…), so it is easier to look after. Nothing changes on screen
- Deleting a backup at the very moment the daily backup is saved can no longer hide that new backup from the list

## 2.59.0

**Correct amounts and dates**
- A bank statement amount like *1.000* is now read as one thousand, not one
- Checking an account's balance late in the evening saves today's date, not tomorrow's
- The daily spending e-mail now comes even on a day you add nothing after going over the limit, and a restart no longer sends it a second time
- The daily spending e-mail counts every currency at its rate, as the rest of the app does

**Behind the scenes**
- About 1,000 lines of old code that nothing used are gone. Nothing changes on screen

## 2.58.0

**Backups you can count on**
- The automatic backup now really happens every day. Before, it only ran when the add-on started, so weeks could go by without one
- When cloud backup is on, each daily backup is also sent to the cloud by itself, not only when you click **Sync**
- Switching cloud backup on works straight away, without restarting the add-on
- A backup you upload keeps the name of its file and is no longer deleted after 30 days
- Uploading a backup or a bank statement larger than 1 MB works
- Uploading a backup no longer makes the other pages wait
- The backup list shows plain names for each kind: Automatic, By hand, Uploaded, Before a restore, Before a repair
- The **Cloud** tab says where the password goes: the add-on's settings in Home Assistant
- A power cut while a backup is being saved can no longer stop MyFinance from starting

## 2.57.1

- The notification bell shows dates like the rest of the app, for example *9 Dec 2026, 18:10*

## 2.57.0

**Settings**
- **About** shows the real version of MyFinance (it said *2.0.0* for a long time)
- The display currency is chosen from the same list box as everywhere else
- The learning model is now **Category suggestions**, with one sentence on what it learned and a normal-size **Train** button
- The **Sign out** button at the bottom is gone: **Logout** at the top does the same
- Debug mode is one switch; its options show only when it is on

**Security**
- Plain cards and figures, tabs without icons (**Two-factor**, **Login history**, **Users**)
- Two-factor sign-in is one sentence with a **Turn on** button; the recommended apps are named in it instead of a blue box
- Login history and users show *Signed in*, *Failed*, *On* and *Off* as text instead of pills, and the row buttons are grey and named

**Backup**
- The line under the title says when the last backup was made, for example *Last backup 9 Dec 2026 at 18:10*
- Two figures instead of four, and the tabs are on one row without icons
- The note for a new backup is a single line, the buttons are normal size, and choosing a backup file to import looks like the rest of the app

**Notifications**
- The four counters, all at zero most of the time, are now one line above the alert history
- Every **Save** button is the same normal-size button on the right
- *On*, *Off* and the counts are plain text instead of pills

**Sign-in screen**
- It shows the MyFinance name and mark, and the button reads **Sign in**

**Everywhere on these pages**
- Labels and dialog titles use ordinary capitals, and dates read *9 Dec 2026, 18:10*

## 2.56.0

**Debts**
- The line under the title says what is still owed, for example *€7,960.99 still owed on 1 loan*
- One card at the top shows **Still owed** and **Paid off** with a single bar, instead of four figure cards and a second progress card
- Each loan is plainer: no *active* pill, no coloured box for the end date. **Payments left**, **Last payment** and **Interest still to pay** sit with the other details, and the bar is one solid blue
- Closed debts are shown with a normal switch, and only when there are some
- The schedule and payment history are in plain figures, and dates read *12 Nov 2029*

**Holdings**
- Names stay on one line, and the type (*ETF*, *Stock*) is plain text instead of a pill
- The row buttons are grey, each with its name for screen readers. All five now fit without scrolling sideways: the price date sits under the price (hover it for the time)

**Categories**
- The four count cards are gone: the counts are already on the tabs
- Under each category, its type and *Managed by the app* are plain grey text. Your icons and colours stay as they are

**Work hours**
- When there is no work profile yet, one sentence and an **Add a work profile** button replace the big clock and the blue banner
- The figure cards are plainer and only show when there are several profiles. The result box is no longer green

**Import bank statement**
- The account box says **Choose the account** until you pick one
- The card is called **Your statement**, the file button matches the app, and the main button reads **Upload and compare**
- Table columns use words instead of abbreviations (**Statement date**, **App amount** instead of *CSV Date*, *Sys Amount*)

**Everywhere on these pages**
- Labels and dialog titles use ordinary capitals (**Add debt**, **Add holding**, **Add recipient**)
- Dates read *9 Dec 2026*
- Phone payments loses the coloured phone icon in its title

## 2.55.0

**Reports, calmer on every tab**
- The tabs sit on one row. On a phone, swipe them sideways instead of scrolling past four rows
- The round charts are gone: spending by category is now a list from the largest to the smallest, each with a bar and its share. The arrow opens the subcategories, and a click on the name shows its lines
- Bars and curves are solid, in the same colours as the Review tab (blue for money in, orange for money out)
- The figure cards on Overview, Monthly summary, Money flow, By category and Tag reports are plainer, without the coloured icon tiles
- Labels use ordinary capitals (**Spending trends**, **All owners**, **Current month**), and dates read *1 Dec*

**Fixed**
- Overview no longer shows *000.0%* when nothing changed, nor *+100%* when there was nothing to compare with
- Net worth history now starts at your first account instead of months of €0.00, and the last row reads **Today** instead of the current month twice
- By category says **Choose a category** in its empty box

**Smaller changes**
- Monthly summary shows one category list instead of a table and a chart side by side
- Money flow: the tables are in plain text (their titles already say income or expenses), and the year box no longer has a button that empties it
- Review: budget bars are grey and turn red only when over, as on the Budgets page (*€90.03 left*)
- Percentages read *61.5%* everywhere, without a space
- Investments: card explanations show in full instead of being cut off

## 2.54.0

**Budgets**
- The line under the title says how much is left in your budgets this month, or how much you are over
- Three figures at the top: **Budgeted per month**, **Left this month** (green, or red when you are over) and **On track** (for example *2 of 3*)
- Each budget shows what is left, or how much it is over in red, then *€348.80 of €650.00*
- A budget you have gone past now shows its real share, for example *193.8% used*, instead of stopping at 100%
- The bar turns red only when you are over

**Savings goals**
- Percentages keep their decimal and lose the space: *47.9%*
- The buttons are larger and easier to tap
- **Kept on** only appears when a goal's money sits on more than one account

**Accounts**
- The line under the title gives your total across all accounts
- **Balances by owner** shows only the people who have accounts. The others are named on one line below
- Balances are no longer coloured unless they are below zero
- The buttons beside each account are grey, and say what they do when you hover them

**Also**
- Dates on Budgets, Accounts and Transactions read *1 Jul 2026*
- The figure cards on Budgets, Recipients and Reports are plainer, without the coloured icon tiles
- Buttons and titles use ordinary capitals (**Add account**, **Recalculate balances**)

## 2.53.0

**A quicker window for adding a line**
- It now starts with what you know first: **Amount**, then **Recipient** (the shop or person), then **Category**. When you have a rule for that shop, the category fills itself in right below, then **Account** and **Date**
- **Owner, due date, description and tags** wait under **More**. They open by themselves when a line already has one, for example a line from a bank statement with its description
- Refunds, loan payments, savings goals and investment trades keep the order they had
- The amount shows the account's currency (€, kr) once the account is chosen
- Empty boxes now say what goes in them (*Choose the account*, *Another category*)
- **Auto-Categorize** is now **Suggest category**, and says how often this shop's lines went to that category

**A calmer Transactions page**
- Three figures at the top: **Money in** (green), **Money out** and **Net**, for all your lines or the ones your filters show. The line under the title says which
- Each line shows the shop first, then its category in grey
- **Filters** and **Export CSV** sit next to the title. Adding a line is the **+ Add** button at the top, as on every page
- The page buttons (first, previous, next, last) and **lines per page** are now at the bottom of the list
- An opened line shows dates as *7 Dec 2026*, and no longer shows its internal number or a repeated currency
- The filters say **Clear** and **Apply**, with larger buttons
- The coloured stripe beside page titles is gone on every page

## 2.52.0

**The new look is now the only look**
- Everyone now sees the new look. If you were still on **Classic**, MyFinance switches you over on your next visit, and your data stays exactly as it was
- **Settings › Appearance** now offers only the theme: **Same as my device**, **Light** or **Dark**
- **Transactions**: the list is grouped by day for everyone, and spending is shown in plain text while money in stays green

## 2.51.0

**The new-look dashboard now shows everything the classic one did**
- **Who spent what**: for each of you, the money that came in and what was spent this month
- **Under Saved**, where the savings went: invested, kept in cash, or taken from money you already had
- **Accounts**: each account's balance, with **See accounts** to open the page
- **Where the money came from**: this month's money in, by category
- **In and out, last 6 months**: a chart of money in (green) and money out (red), with the totals
- **Budgets**: every budget this month, how much is used, and how many are over
- **Spending forecast**: what this month will likely end at, the bills and loan payments still to come, each budget's forecast, next month's forecast and what it is made of, and how close the forecast usually gets. On a past month, it shows the forecast against what was really spent
- **Savings goals**: each goal still running, how far along it is and how many days are left
- Each new block can be hidden or moved with **Edit dashboard**, like the others. If you already arranged your dashboard, the new blocks appear at the bottom
- **Fixed**: on a past month that went over its budgets, the bar at the top is now red instead of blue

## 2.50.0

**A calmer dashboard in the new look**
- **Closing last month is now one line** (*Close November 2026 · 0 of 4 done*). Press **Start** to see the steps, and **Hide** to fold them away again. It no longer takes over the top of the dashboard
- **This month**: the cards line up, and the small line under each figure now says what it is (*All of November: €2,168.18*). On a phone, the cards sit two per row
- **Budgets nearly used or over**: the title now says that it also lists budgets that went over
- **Where the money went**: the biggest category is in blue and the others in grey, and all the bars end at the same place
- **What you own**: the curve starts at your first month with money in the app, instead of a jump from zero. Its tooltip reads *Net worth: €…*
- **Quieter everywhere**: a plain page background without coloured patches, solid progress bars, menu headings in normal letters (*Daily*, *Wealth*), and **Edit dashboard** is a small button on a phone
- The classic look has not changed

## 2.49.0

**Import bank statement: Revolut, every currency at once**
- **Revolut**: choose the statement CSV from the Revolut app, the same file for all your currencies. No columns to choose: the app knows it, and reads the dates from the file's name
- **Each currency is its own account**, as at Revolut. The page compares the account you chose with its own currency's lines, and shows the others (EUR, NOK, DKK) in *All accounts on this statement*, each next to its balance in the app, with **Agrees: mark as checked**
- **Revolut's fees**: Revolut puts the fee in a column of its own. The app now counts it in, as you do (*Juice Bar 11,95 + 0,18 fee = 12,13*). If you entered the fee as a separate line, the two lines together count as found
- **The savings pot**: money sent to the pot and back counts as found against the one line of interest it earned
- **Fixed**: two lines of the same amount were said to *cancel each other out* even between different people (money received, then the rent paid with it). Now that only happens for money sent and sent back **by the same person**; anything else shows as a line to add

## 2.48.0

**Close each month together, then get its review on Signal**
- **A new card on the dashboard: "Close November 2026"**. It shows what is left before last month can be called done:
  - **each account with a bank statement**: done once you import its statement and **Mark as checked** agrees with the bank up to the month's last day. **Import statement** opens the page with that account already chosen
  - **each account you check by hand**, like a credit card paid in one go early the next month: done once one of you presses **I've checked it**
  - **each of you**: tick **I've added all my lines for November 2026** once all your lines are in. Changed your mind? **Undo** takes the tick back
- **Reminders**: from the **3rd of the month**, and every 3 days after that, the bell and Signal say what is still to do (*Still to do: import the bank statement of Livret A…*). They stop as soon as everything is ticked. In the settings you choose **the first day**, **how often**, **pause them until a date**, or **turn them off** (the card and the review keep working)
- **The month's review, once everything is ticked**: right away, on Signal and under the bell, a short summary: money in, money out, saved, the change from the month before, what changed most, unusual purchases, the change in what you own, and a link to **Reports › Review**
- **Settings** are on the **Notifications** page, under **Month close**: the accounts to check (current and savings accounts at first, cash left out) and for each one **with its bank statement** or **by hand**, who ticks, the reminders, and the address of MyFinance for the link in the message. An administrator can switch it all off there

## 2.47.0

**Import bank statement: Caisse d'Épargne's PDF, and the dates come from the file**
- **Caisse d'Épargne**: choose the monthly statement **PDF** (*RELEVES_….pdf*). Every line is read, with its full message (*JOYEUX ANNIVERSAIRE…*), and the app checks that the lines add up to the statement's balance before showing anything
- **All your accounts in one go**: the statement lists the balance of every account (current account, Livret A, LEL, PEA cash). The page shows each one next to its balance in the app on the statement's day:
  - the app recognises *LIV.A* as your **Livret A**, *L.E.L.* as your **LEL** and so on. If it guesses wrong, or can't tell, choose the account once and it is remembered
  - an account that agrees: **Agrees: mark as checked**, one click
  - an account that differs: **Compare its lines** compares that account with the same file
- **One payment for several purchases**: the life insurance's monthly payment (*PRLV SURAVENIR −210*) is one line at the bank, but several fund purchases in the app. They now count as found, as long as they come within a few cents of the payment (the funds' rounding). The match says *One payment for 8 purchases in Patrimoine Vie Plus*
- **The dates come from the file**: as soon as you choose the file, the page says what it covers (*Caisse d'Épargne statement from 15 Oct to 14 Nov 2026*) and which days it will compare. **Change the dates** is there for the rare times you want a shorter period

## 2.46.0

**Import bank statement: Trade Republic's PDF, and a comparison you can trust**
- **Trade Republic**: choose the account statement **PDF** from the Trade Republic app (*Account.pdf*). Every line is read, and the app checks that they add up to the statement's own balance before showing anything
- **Fewer false alarms**. Before, a year of Trade Republic showed about a hundred lines "not on the statement" where there were five:
  - money **coming in** was counted twice
  - a payment could be paired with a refund of the same amount
  - card payments the bank books **a few days later** (up to 5) were missed
- **The balance on the statement's last day**: *The app is €12.50 below the statement on 5 Dec*, with the statement's balance and the app's **on that day** (lines added since no longer get in the way). When they differ, it says **the last day they agreed**, so you know where to start looking
- **Each line left over says why**:
  - **Cancelled out**: money sent and sent back the next day. Nothing to add
  - **Probably entered twice**: the same amount and shop a few days apart. **Delete** removes the extra one, after asking
  - **The amount is probably wrong**: the same shop, a different amount. **Correct** opens the line
  - **One line for several**: two plane tickets entered as one expense now count as found
  - **Shares of a new listing (IPO)**: Trade Republic takes the amount asked, then gives back what was not allotted. The two lines count as **one purchase**: what they come to together, tax included (put the tax in the trade's *Tax*). If the purchase is missing, **Add** opens it with that amount
- **Tax or fees missing from a purchase**: when the bank took a little more than the purchase in the app (up to 5 € or 2 %), the page says so, with **Add as fees** and **Add as tax**. One click completes the purchase and the lines match. The statement never says which of the two it is, so the page suggests one by **our own rule**, and says so:
  - a **savings plan** has no fee at Trade Republic: probably **tax**
  - exactly **1 €** on another order is Trade Republic's order fee: probably **fees**
  - anything else: you choose
- **Shares bought**: for each fund or share bought from this account, the number of shares on the statement next to the number in the app. A **savings plan purchase** missing from the app opens, with **Add**, as an investment trade with its shares and price
- **Mark as checked** (was *Complete Reconciliation*) records that the account was right on the statement's last day. **The next import starts the day after**, so only the new lines are compared. If the balances still differ, it is saved as "not matching" and the next import starts again after your last good check
- **From** and **To** are filled in for you: from the day after your last check to the end of the statement

## 2.45.0

**Savings goals: keep going, invest each month, and 20 years ahead**
- **A goal with no amount to reach**: leave *Amount to save* empty and say how much to put aside each month (a safety cushion, money for the children). It keeps going: no end, never "reached". *Put it aside automatically* adds the whole month's amount
- **Invest each month**: when you make a new goal, choose **Invest each month**, then the investment account and the amount (*€300 into the world fund*). The goal follows the **purchases** on that account: *€300 still to invest this month*, then *This month's €300 is invested*. Its card says what the account is **worth today** and how much went in since the goal began
  - **Add a purchase** on the goal opens the usual *Add transaction* window, ready for a purchase on that account (for a gold account: a transfer into it)
  - A **reminder** under the bell (and on Signal) on the day you choose, when the month's amount is not invested yet
  - Nothing is put aside or taken out by hand: the purchases are what count. It is not offered in *Put aside for a goal* or *Paid from a savings goal*
- **In 20 years**: a new card under the goals shows what your monthly investments and the goals with no amount to reach **could be worth**, year by year, next to what they hold today plus what you put in. Each goal has an **Expected growth per year** (the pencil): a guess, not a promise; 5 % is suggested for an investment, none for savings. The table gives each goal in 5, 10 and 20 years. Goals with an amount to reach stop there, so they are not in it
- **Reports › Review** shows a monthly investment with what was invested in the period and what it is worth today
- The top of the page says what is still to invest this month, next to what is still to put aside

## 2.44.1

**Phone payments: fixed, and simpler to review**
- Fixed: the page stopped with *"a.map is not a function"* when the dashboard (new look) had been opened before it
- Each payment is now shown **complete and filled in**: date, amount, account, owner, shop, category (or where a transfer went, the investment and shares)
- **Accept** adds it exactly as shown. **Modify** opens the **same window as the Transactions page**, already filled in, to correct anything first (the **owner** when your wife used the card, the category with the usual buttons, the account…)
- What you correct in Modify is remembered for the next ones, as with Accept
- What the app cannot guess yet says *to choose: use Modify*, and Accept waits until it is set

## 2.44.0

**Phone payments: what your phone saw, ready to add**
- New page **Phone payments** (in the menu under *Daily*, with a counter when something waits). Each Trade Republic or Google Wallet notification your phone collected becomes a **proposal**: the notification as it came, and the line the app suggests
- **Nothing is added until you approve it**: **Add** when the suggestion is right, **Change** to open the usual *Add transaction* window already filled in, **Skip** when it is not a payment to add
- What it understands: **card payments** (abroad, the amount actually taken in euros, the foreign amount kept in the note), **transfers sent and received** (to one of your accounts, or a **loan payment**, e.g. the car loan), **savings plans** (a buy, with the shares estimated at the last price for you to check), **Saveback** (income, and the buy it paid for), **dividends**
- The **same payment** reported by Trade Republic and Google Wallet shows **once**; **"Confirm payment"** messages (security checks, not payments) are left out, under *Dropped*
- The category comes from your rule for that shop, else from how you usually file it; a shop never seen asks you once
- **It learns**: the account, the card, where a person's transfers go are remembered for the next ones (and can be forgotten at the bottom of the page)
- When a line looks **already entered** (same amount, a few days around), it says so, with an **Already entered** button
- Anything it does not understand is kept as **Not understood**, never lost
- The 21 notifications already collected are ready for review

## 2.43.1

**Savings goals: which account the money is on**
- Each goal shows where its money is kept: **Kept on** *Daily account €1,650 · Anna's account €400 · Not on a specific account €100*, with a bar for each
- **Where the money is** now names, under each account, the goals its set-aside money belongs to
- **Move**: after you moved money between your accounts, note it on the goal (*from Daily account to Livret A, €500*). The goal keeps its total; only where it is kept changes. It is also how money put aside *not on a specific account* gets placed on one. A move is one line in *What went in and out*, which you can correct or delete
- When you put money aside, the account picker says how much is **free on this account**

## 2.43.0

**Loans paid back, everywhere**
A loan without interest was invisible outside the Debts page and the budgets: paying it back is not spending, so the reports left it out. Now:
- **Bills coming up** (both dashboards) lists each loan's monthly payment on its day, moved to next month once this month's is paid, and never more than what you still owe
- The new-look dashboard's **This month** has a fifth card, **Paid back on loans** (click it to see the lines)
- **Spending Trends**: *Debt* counts your loan payments, shown as *Debt (with loans paid back)*, in the chart, *What changed* and the ring
- **By Category › Debt** lists each loan's payments, as *Car loan (paid back)*
- **Overview › Cash flow** shows what was paid back on loans, and what was invested, as their own lines
- **Spending prediction**: *Loans still to pay this month*, and *Plus loan payments* next to next month's forecast. Its *Debt* budget line now counts the loans too

*Money out* and *Spent* still count spending only everywhere, so nothing is counted twice.

## 2.42.1

**Review: loans and investments**
- New block **Where the money went**, under the four figures: what came in, and what became of it: **spent**, **invested**, **paid back on loans**, and **kept in cash** (red when it was taken from what you already had). The same split as the Monthly Summary and Money Flow tabs
- **Debt now counts your loan payments** in *What changed most* and in the chart (now called **By category**), as your Debt budget does: it shows as *Debt (with loans paid back)*. Before, a month where you paid back the family loan showed *Debt: spent less, €0*
- *Money out* still counts spending only, with *Also paid back on loans* under it, so nothing is counted twice

## 2.42.0

**Savings goals, reworked**
- **Budgets & Envelopes** is now **Budgets & Savings goals**, and the page speaks plainly: *Put money aside*, *Take money out*, *Close the goal*, with a hint under each field
- **Every entry can be corrected or deleted** (the pencil and bin in *What went in and out*). The amount saved always equals what went in and out, so it can no longer drift. If a goal held more than its entries, that amount is kept as a *Starting amount*: nothing is lost
- **Where the money is**: the page shows, for each account, what it holds, what is set aside for goals and what is **free to spend**, with a warning when goals count on more than the account holds. The Accounts page shows it under each balance too
- **What this month asks**: each goal says how much to put aside this month (from its own monthly amount, or what is left spread until its date) and whether it is done: *€150 still to put aside this month*, or *This month's €150 is put aside*
- **Put aside for a goal** is in the **Add transaction** window, under *Special*, like a loan payment
- **Paid from a savings goal**: when you add an expense you saved for (the hotel, the new TV), choose the goal and it goes down by that amount. Change or delete the expense and the goal follows
- **Automatically each month** (optional): on the day you choose, the month's amount is noted as put aside on its account. Or, instead, a **reminder** under the bell (and on Signal) when it was not done
- **Goal reached**: it says so, under the bell too, and offers to close the goal, which frees its money
- A goal can belong to one of you or both, and be kept in another currency (SEK, DKK…) on accounts in that currency
- The progress bar is never red any more: being a third of the way is not bad news
- Fixed: a transaction a goal was linked to could not be deleted

## 2.41.1

**Loans paid back, on the Review**
- Under **Money out**, the Review now also shows what you **paid back on loans** in the period, for example *Also paid back on loans: €250.00*. It is money that left your accounts, but not spending: it makes what you owe smaller (what the loan paid for was counted when you bought it)
- An extra payment on a loan now counts in full in the Review's **Loans** section

## 2.41.0

**Loan payments now count in the Debt budget**
- A payment made with **Add transaction › Loan payment** (or on the Debts page) now counts in your **Debt** budget, the whole amount, including loans without interest. Before, the budget did not see them at all
- It shows everywhere budgets do: the Budgets page, the budget alerts and the Review

**Colours on the Review**
- The amounts now say at a glance how things went: **green** for money in and money saved, **red** for money out or a loss, **grey** when there is nothing (€0)

## 2.40.0

**Review: charts**
- **Month by month**: money in, money out and what you saved each month. For a year, its 12 months (a month not finished yet is drawn lighter); for a month, the 12 months up to it, with that month standing out. Click a month to review it
- **Where the money went**: each category as a bar, beside a usual month (or last year, once it was tracked). Click a bar to see its lines
- **Spending through the month**: what you spent, added up day by day, against how a usual month goes. Above the dotted line, you are spending faster than usual. For a year, month by month
- **Budgets**, for a year: a row of 12 squares per budget, green ✓ kept, red ✕ over
- **What you own** now has a line of its value at the end of each month
- Point at any chart to see the exact amounts. The charts print too

## 2.39.1

**Review: no more comparisons with months you were not tracking yet**
- A month or year with no income and no spending recorded (for example before you started with the app, even if some investment purchases were entered for it) now shows **Not tracked** instead of a difference, and is no longer used in the sentence at the top or in *What changed most*
- A month is now summed up against **the month before** (*…€414.61 less than in October 2026*); the same month last year stays on the cards when it was tracked
- The *usual month* in *What changed most* only counts tracked months, so it no longer looks lower than it is

## 2.39.0

**Review: your month or your year on one page**
- **Reports** now opens on a new tab, **Review**, made for going through your finances together. Pick **A month** (last month to start with) or **A whole year**, and both of you or one person
- It starts with one sentence, for example *In November 2026 you saved €3,299, 58.9 % of what came in*, then money in, money out, saved and the share saved, each **against the month before and the same month last year** (for a year: against last year). A month or year not finished yet is compared with the same days of the other one
- **What changed most**: the categories you spent more and less on. For a month, against a usual month; for a year, against last year. Click one to see its lines
- **Biggest expenses**: the largest lines, bills included
- **Unusual purchases**: the ones that stand out, that is not a regular bill (like the rent) and much bigger than what you usually pay for that kind of thing
- **Budgets**: kept or over for the month; for a year, how many months each was kept, and which months it went over
- **What you own** at the start and the end, with your investments' return and dividends; **loans** repaid and still owed; **savings goals** and what you put aside
- **Print / Save as PDF** gives a clean page to keep
- All the other tabs are unchanged

## 2.38.0

**Who lent you the money**
- In **Add transaction › Loan received**, a new field **Lent by** asks for the bank or person who lent you the money. Pick one from your recipients or type a new name
- Left empty, the line keeps the loan's name, as before

## 2.37.0

**Dividends expected**
- **Reports › Investments** shows **Dividends expected in the next 12 months**: month by month, with the total, and which investments pay them
- It is the same as the last 12 months, per share, for what you hold today: if you bought more since, it expects more; an investment you sold is left out. Companies can change their dividend, so it is an expectation, not a promise

## 2.36.0

**Where your money is invested**
- **Reports › Investments** shows two new cards: **By region** (World, Europe, France…) and **By sector** (Diversified, Technology…), with what each holds and its share
- They use the *region or country* and the *sector* of each investment. Set them on the **Holdings** page, in the window of each security: the fields now say what to write, and suggest common answers so the same region is always written the same way
- What has nothing set yet shows as *Region not set* / *Sector not set*, with a link to where to fill it in

## 2.35.0

**Your yearly return**
- **Reports › Investments** now opens with **Your yearly return**: what your money earned per year, for example *+6.2 % a year*. It takes into account *when* you put money in or took it out, so a big purchase last month does not drag the figure down, and dividends count as money you got back
- Each investment in the table has its own **Per year** figure
- Over less than a year the figure is given **for the period** instead (*+3.0 % in this period*): one good month would otherwise look like a huge yearly rate
- Fonds euros and other contracts with a statement value are counted at their statement value, as everywhere else
- In the new look, the dashboard's Investments block says *Growing 6.2 % a year since March 2021*

## 2.34.0

**Bills coming up**
- New card on the dashboard (both looks): **Bills coming up** lists the bills of the next 30 days, with the day and the usual amount, and below, the ones that come every 3 months or every year later in the year (*Health insurance · January · €480*)
- The app finds them by itself from what you paid in past months: a shop or person paid every month (or every quarter or year) for about the same amount. Nothing needs to be set up, and nothing is added to your lines
- A bill already paid this month moves to next month. One whose usual day has passed without a payment says *Usually paid by now, not seen yet*
- In the new look, the top of the dashboard also says how much is still to come in bills this month

## 2.33.0

**Rules: lines that file themselves**
- A rule says where the lines of a shop go: *lines from REWE go to Food › Groceries*. When you add a line, or add one from a bank statement, and its shop or description contains those words, the category is filled in by itself, with a note saying which rule did it. You can still change it
- **Make a rule from the add window**: after choosing the category for a shop, tick *Always file lines from "REWE" under this category*
- **See and change your rules** on the **Categories** page, in the new *Rules* card: add one (the words to look for, and the subcategory), or delete one
- A rule wins over the suggestion made from your past lines. When two rules match, the longer words win (*REWE Getränke* before *REWE*)
- Rules are in *Download all my data*

## 2.32.0

**A new look, if you want it**
- **Settings › Appearance** now offers a **New look** next to the **Classic** one you know. Each of you chooses your own; it is saved with your account, so it follows you on every computer and phone. Switching changes only how the screens look, never your data, and you can switch back at any time
- Nothing changes until you choose it: everyone starts on Classic
- The new look is calmer and easier to read: frosted panels, softer colours, no glow behind every figure. It comes in **light** or **dark**, or **the same as your device** (light by day, dark at night if your phone or computer does that)
- The app is called **MyFinance** in the menu when the new look is on

**In the new look only**
- **A new dashboard** that answers first: *how much is left in this month's budgets*. Then the budgets nearly used, this month in numbers, what you own minus debts over the last 12 months, where the money went, and your investments
- **Edit dashboard** (top right): hide what you do not need and change the order. It is remembered for you
- **Transactions** are grouped by day, under *Today*, *Yesterday*, *Mon 17 Nov*…, in one panel; ordinary spending is no longer red, only money coming in is green
- **Adding a line**: your six most used categories are buttons above the list, one tap each

## 2.31.0

**Behind the scenes** (nothing changes on screen)
- The app now runs on current versions of everything it is built with (Python 3.14 and the libraries around it), instead of versions from 2023. This keeps it secure and lets future features use what is new
- Four parts that were installed but never used were removed, so the add-on is smaller
- The add-on now installs on 64-bit machines only (PC, Intel/AMD mini PC, 64-bit Raspberry Pi). Home Assistant no longer provides the base for 32-bit ones; your server is not affected

## 2.30.0

**Download all your data**
- New on the **Backup** page, *Create Backup* tab: **Download all my data**. You get one zip file with everything you entered: accounts, lines, categories, budgets, envelopes, investments, debts and more
- The files are spreadsheets: they open in Excel or LibreOffice. *transactions_readable.csv* lists every line with the account, category and owner by name; a *README.txt* says what each file holds
- Passwords, sign-in details and stored settings are never included
- Only an administrator can download it, like a backup

## 2.29.2

**Behind the scenes** (nothing changes on screen)
- The app's lettering now comes from your own server. Opening a page no longer contacts Google
- A part that was installed but never used was removed, so the add-on is a little smaller
- Updates to the parts the app is built with are now proposed automatically every week, so they no longer fall years behind

## 2.29.1

**Fixed**
- **Settings › Phone app › Upload a new version** left a blank page and did not upload the app. It now uploads it
- An error from the server on the Phone app and Signal cards now shows as a message instead of a blank page

## 2.29.0

**The phone app collects your payment notifications** (first step)
- With phone app 1.2.0, the phone can send the notifications of **Google Wallet**, **Samsung Wallet** and **Trade Republic** to your server. Turn it on in the phone app: Settings › *Send my payment notifications*, and allow MyFinance in Android's *Notification access*
- For now they are **only collected**, exactly as they came: no line is added yet. Once a few real ones are in, they will be read into lines to review
- See them on the **Notifications** page, under *Payments seen by the phones* (administrators only); each can be deleted, or all at once
- The phone's access key can add these notifications and nothing else: it still cannot change or delete anything

**The phone app updates itself from your server**
- **Settings › Phone app**: download the app (to install it on a new phone), and, for an administrator, **Upload a new version**. The version is read from the file
- The phone app then offers the update by itself, once a day or from its settings (*Check for updates*): one tap downloads it from your server and opens Android's installer. No store, no cable

## 2.28.0

**Budget alerts on Signal**
- The alerts under the bell can now also arrive on **Signal**, on your phone and hers. Set it up on the **Notifications** page, in the new *Signal* section: the address of your signal-cli-rest-api server (e.g. on TrueNAS), the Signal account it is linked to, and who receives the messages (phone numbers or a Signal group). **Send a test** checks it all at once, and says what is wrong if it fails
- Your own Signal account works: link the server like Signal Desktop (Settings › Linked devices). Messages then come from you: she gets them in your chat, and you get them in *Note to Self*, both with a notification
- Each alert is sent once. If the server cannot be reached, the alert waits and goes at the next try, for up to a day. Turning Signal on does not send the older alerts
- The page shows when the last message went out, or why it failed
- Only an administrator can change the Signal settings

## 2.27.0

**Budget alerts in the app**
- The **bell** at the top of every page now shows your budget alerts, with a red number for the ones you have not read: *"Groceries (Fabrice): 90% used — €270.00 of €300.00, €30.00 left (November 2026)"*. Click one to open the Budgets page, or **Mark all as read**. Each of you has your own read and unread
- Every budget alerts at **90%** and again when it **goes over**. The 90% can be changed on the Notifications page
- **Your own levels**: in a budget's window, *Extra alerts (%)* takes more levels for that budget, e.g. *50, 75*
- **Each alert comes once** per budget, per month (or per year for a yearly budget), even after a restart. When one purchase takes a budget past several levels at once, you get one alert, the highest
- It works however the spending got in, typed, edited or imported from a bank statement, and the app also checks every hour on its own
- Budget alerts are no longer sent by e-mail

**Yearly budgets count the whole year**
- A **yearly** budget is now compared with what was spent **since 1 January**, against its full amount. It used to be a twelfth of it, against the month alone, so a yearly *Holidays* budget looked exceeded the month you booked the trip. Its card on the Budgets page says *"2026 so far"*
- A monthly budget is unchanged: the month's spending, against its amount

**Fixed**
- Changing a budget's **currency** in its window was not saved

## 2.26.0

**Work Hours from your salary**
- A work profile can now take its salary **from your salary lines** instead of a figure typed once: the average pay received per month over the last 12 months (or 3, 6 or 24), for the person who receives it. Bonus and overtime count, reimbursements do not, and a month with no pay is not counted as zero. It follows your raises by itself
- Only the **hours per month** are still typed. The page says where the salary comes from: *"Average of 11 payments, Jan 2026 – Nov 2026"*
- Existing profiles stay as typed until you switch them (pencil › Salary › From my salary lines)
- **Expenses show what they cost in working time**: *"≈ 3 h 10 of work for Fabrice"*, when you open an expense on the Transactions page and under the amount when you add one

## 2.25.0

**Reports › Investments in percent too**
- **Total return since the start** now also says it in percent, on everything you put in
- **Market gain** in percent: how much the investments themselves moved, on the value at the start plus what you bought (a large purchase in the middle of the period does not count as a gain)
- **Dividends**: their yield on the average value held. **Fees and tax**: what they are as a share of what you bought
- The holdings table has two new columns: **Gain %** and **Weight** (share of the portfolio)
- The allocation chart shows each slice's percentage
- The value chart has a **€ / %** switch: in percent, it shows the return on the money put in month by month

**A clearer menu**
- Grouped by how often you use it: **Daily** (Dashboard, Transactions, Import bank statement), **Wealth** (Accounts, Holdings, Debts), **Planning** (Budgets & Envelopes, Work Hours), **Analysis** (Reports), **Organise** (Categories, Recipients), **System** (Settings, Security, Backup, Notifications)
- *Reconcile* is now called **Import bank statement**
- **Budgets** and **Envelopes** are one page with a tab each; old links still work
- **Settings** no longer repeats the password change (Security page) or the backups (Backup page); its Debug section is only shown to administrators

## 2.24.0

**One payment back for several expenses**
- A refund can now pay back **several expenses at once**: a friend paying three months of a shared subscription, or one reimbursement for several bank fees. In *Turn into a refund*, or in the refund form, use **It also pays back another expense** and give each expense its part. The app saves one refund line per expense, on the same date and account, adding up to what arrived

**Money received from a loan**
- New special entry **Loan received** in *Add transaction*: money lent to you arriving on your account, in one go or in several parts. It counts as neither income nor spending, and what you owe does not change
- The Debts page shows for each loan **Received: X of Y**
- A line already filed as income (such as *Other Income › Loan*) can be fixed with **Turn into: Loan received** on the Transactions page

**Change the category of many lines at once**
- Each line on the Transactions page has a **tick box**, and **Select all on this page** sits above the list. Choose a category and subcategory and **Apply**. Trades, loan payments and refunds keep theirs
- Tip: filter first (payee, account, dates), then select all

**New category window**
- Same layout as the recent windows, with a hint under each field
- **Icons**: over 100 in groups (food, home, travel, money, health, leisure, family), with a search box
- **Colour**: move along the colour bar, the square shows the colour under the cursor; click (or drag) to keep it. A second bar makes it lighter or darker, and the quick colours stay underneath

## 2.23.0

**Categories tidied up, and tools to finish the job**
- **The categories the app uses itself** (Investments, Investment Income, Debt Interest, Debt Principal, Transfer, and subcategories such as *Securities Purchase* or *Dividends*) are marked **Managed by the app** on the Categories page: they can no longer be renamed or deleted, and a line can no longer be filed under one by hand. Three gold payments had ended up as *Securities Purchase* that way
- **Old leftovers removed** when nothing uses them: *Investment Fees*, *Trading Costs*, *Sale Proceeds*, *Rental Income*, *Debt › Mortgage*, *Debt › Loan Payment* and the *Envelope* category (envelopes never create transactions). One still in use stays until its lines are moved
- The Categories page shows **how many lines** each subcategory holds. New **Move its lines** button (arrows) moves the lines entered by hand to another subcategory; a subcategory can also be moved to another category with its lines (pencil › Category)
- **Neither income nor spending**: a category of that kind other than *Transfer* no longer asks for a second account, and the form asks **Money in / Money out**. Use it for work expenses your employer pays back, or money borrowed: they move your balance without counting as income or spending
- **Turn into a refund**: on a line of income, turns money that paid back an expense (filed as *Other Income › Refund* before refunds existed) into a refund of that expense, which then lowers its category instead of counting as income

## 2.22.0

**Investments: one place for each thing**
- The Investments page is now **Holdings & securities** (still in the menu as *Holdings*): what you own, its prices, and the securities. The cards and the allocation chart moved to **Reports › Investments**, which gains a **Total return since the start** card
- **Every trade is now made from the Transactions page.** Add one with *Add transaction › Investment trade*. A trade's line in the list (marked *Trade*) now has **Edit trade**, which opens it with everything filled in, and **Delete**, which removes the whole trade after saying so
- New **Show** filter on the Transactions page: *Investment trades only*. Each holding has a **See its trades** button that opens the Transactions page on that holding's trades
- Adding a holding now only asks for the security and the account; the trade form then opens to record its first purchase

## 2.21.0

**Fonds euros and gold savings plan: the value from your statement**
- A fonds euros or a gold savings plan has no market price: your advisor or Geiger tells you what it is worth. You can now copy that value, with its date, into the app
- **Fonds euros** (on the Investments page): the **$** button now asks for the *value from your statement*. "Bond" is renamed **Fonds euros**, and a payment into it only asks for the **amount paid**: no units or price to invent
- **Gold savings plan** (on the Accounts page): a new **Update value** button (coin icon) on an investment account without securities. Copy Geiger's *Aktueller Rückkaufswert* and its date
- Until you enter the next value, the payments made after that date are added to it, so your monthly 150 € counts the day it is paid. The line says where its value comes from: *"From your statement of 1 Dec 2026 + 150,00 € paid since"*
- Your gain is that value minus what you paid in. Before you enter a first value, nothing changes: the line is worth what you paid
- The same value is used everywhere: account balances, net worth now and over time, the Investments page and the Investments report. A value can be cleared to go back to what was paid

## 2.20.1

**Bonds and fonds euros are worth what you paid again**
- 2.20.0 valued a bond without a price at your latest payment times the number of payments. A line entered as "1 bond = the amount paid" for each payment (a fonds euros, say) lost most of its value: 5 000 €, then 2 000 €, then 3 000 € showed as 9 000 € instead of 10 000 €, and less still after a small payment. Nothing had been deleted: only the calculation was wrong
- A bond without a price is now worth what you paid for it, fees included, everywhere (Investments page, account balance, net worth, reports). The page says *"What you paid"* under it. A value you type with the **$** button still comes first
- Shares, ETFs and funds keep their latest purchase price

## 2.20.0

**Funds without a market price are valued at your last purchase price**
- Yahoo has no price for many funds (most French funds, life insurance). They were valued at the average of everything you paid, so they always showed no gain or loss. They are now valued at the price per unit of **your latest purchase**, the most recent real price you know
- The Investments page says so under the price: *"Last purchase · 10 Mar 2026"*. A price from Yahoo, or one you type with the **$** button, still comes first
- Your cost, and so your gain, still come from what you really paid
- The same value is used everywhere: the Investments page, the investment account balance, net worth now and over time, and the Investments report
- After **Update prices**, these funds are no longer counted as "failed": the summary says how many are "at last purchase price", and bonds and crypto show as "priced by hand"

## 2.19.1

**Investment prices update again**
- **Update prices** on the Investments page failed for every share and fund: Yahoo Finance was refusing the app ("Too Many Requests"). The app now uses an up-to-date connection to Yahoo that it accepts
- Each price is now a single request to Yahoo instead of up to five, so a refresh of all your investments is quicker and less likely to be cut off
- If Yahoo does limit requests, the update stops straight away and says so: *"Yahoo is limiting requests right now. The prices already fetched are saved; try again in a few minutes."* The automatic daily update then tries again later
- Refreshing the price of a single holding now tells you when it fails, instead of doing nothing

## 2.19.0

**Investment trades from anywhere you add a transaction**
- The category list of the add-transaction dialog has a new special entry, **Investment trade**: it switches the form to the same fields as the Investments page (account, security, buy / sell / dividend, quantity, price, fees, tax) and records the trade the same way
- The Investments page's trade dialog and this one share one form

**Choosing an account is clearer**
- Every account picker now looks the same: accounts are grouped (Bank accounts, Savings, Cash, Investment accounts), each named first, then whose it is, the bank and the currency
- The account field says what it is for: the account the money was paid from, arrives on, or leaves for a transfer
- In a trade, the security list shows each share or fund by name with how much is held, and the form says what to do when there is no investment account yet, or nothing held in the chosen one

**Categories page**
- A **Special** card lists the entries that only exist in the transaction form (Refund / Reimbursement, Loan payment, Investment trade) and what each does. Both screens read the same list, so they can no longer disagree

## 2.18.0

**Real exchange rates, at the date of each transaction**
- The rates for DKK, SEK and NOK now come from the **European Central Bank**, updated every day. They used to be typed by hand and had not changed in a year: NOK was 6% off
- Each transaction is converted at the rate of **its own date** (on a weekend, the Friday before). Your account balances and current net worth use the latest rate, and each point of the net worth chart uses the rates of its date
- The first update loads the rates back to your first transaction. On a copy of your data from 28 November, this moved 2026 income by about +106 € and spending by about +100 €
- **Settings › Currency Management** shows where each rate comes from (ECB or manual), the date of the latest rates, a **Refresh now** button and a switch to stop the daily update. A currency the ECB does not publish keeps the rate you type. Only currency codes and dates are sent (to api.frankfurter.dev)
- A currency used by an account can no longer be switched off, and an amount in a currency with no rate is reported in the log instead of silently counting one for one

## 2.17.1

**Reports stay fast as your history grows**
- Each amount in a foreign currency (DKK, SEK, NOK) was converted with its own trip to the database, so every report slowed down a little more each year. The rates are now read once per report. On your data, Money Flow for a year drops from about 0.5 s to 0.12 s; with five years of history, Spending Trends goes from 1.7 s to 0.2 s. The figures are the same
- The net worth trend adds up each account's transactions in the database instead of reading them one by one for every month

## 2.17.0

**Signing in is harder to attack, and easier on you**
- **Wrong passwords lock the address they came from, not your account.** Five wrong attempts lock that address for 15 minutes; you can still sign in from home. Thirty from anywhere within an hour lock the account. Before, anyone could lock you out with five wrong passwords
- **MFA codes cannot be guessed:** wrong codes count like wrong passwords, and a code works only once
- **Log out everywhere** (Security page) ends every browser session at once, this one included, optionally disconnecting the phones too. Changing your password does the same for your other sessions, and keeps you signed in here
- A session lasts at most **30 days**, however active
- A password change that is owed (a new install, or after an admin reset) is required by the server before any data is shown. **Change Password** is now on the Security page too, where that change is asked for; it could not be done there before
- Sign-in attempts are limited to about ten a minute per visitor, and the browser refuses scripts from anywhere but the app (Content-Security-Policy)
- The login history now shows your real address behind the Cloudflare tunnel

**Phone access keys**
- The phone app gets its own key the next time you sign in from it: created once, never expiring, and **read-only**: it can show your figures but never change them, and never reach admin functions such as backups
- **Security › Phone access** lists the connected phones with when they were last used, and disconnects any of them

## 2.16.5

**Backups and restores are safe while the app is running**
- A backup copied the database file while the app could be writing to it. It could catch the file half-written, or miss the latest changes still waiting to be written into it. Backups now take a consistent snapshot through the database itself
- Restoring wrote the backup over your data first and checked it afterwards: a damaged backup left your data damaged too. The backup is now unpacked and checked first (checksum and database integrity), and your data is only replaced once it passes. A backup from an older version gets this version's upgrades straight away
- An uploaded backup that is not a valid database is refused
- Backups no longer disappear from the list: the daily automatic backup and the Backup page kept separate lists, and each saved over the other

## 2.16.4

**Reconcile: money arriving by transfer is booked the right way round**
- On the Reconcile page, a bank line for money **received** by transfer was booked as money leaving the account, so both accounts ended up off by twice the amount. For an incoming line the window now asks **From Account** (where the money came from) and records the transfer from there. Between two currencies, each account keeps its own amount

**A transfer always has its other account**
- A transfer saved without the account on the other side left the money nowhere: it left one account and counted neither as spending nor anywhere else. The account is now required, and it must be a different account. Between accounts in two currencies, the amount in the other currency is required too

**Data check: transactions before the opening date**
- **Transactions before the opening date that still count when edited** finds rows dated before their account opened that were never marked as such (an opening date set after they were entered). The balance already leaves them out, but editing or deleting one would have changed it. The repair marks them; no balance changes

## 2.16.3

**Editing an account no longer changes its balance**
- Saving an account wrote back the balance the edit window had loaded. A transaction added while the window was open (by the other person, for example) then disappeared from the balance. The balance is now read-only when editing: it comes from the opening balance and the transactions
- The **currency** of an account cannot change once it has transactions: they are amounts in that currency, and changing it silently re-read every one of them
- Changing the **opening balance** or the **opening date** now recalculates the balance from the transactions. Transactions dated before the opening date count as covered by the opening balance
- Editing an account that has no bank works again

## 2.16.2

**The spending prediction is about 60 times faster**
- The next-month prediction on the dashboard took around 10 seconds with a year of transactions, on every visit and after every save. It now takes a fraction of a second
- The figures are exactly the same: the bills are found the same way, only in one pass over your transactions instead of one per recipient

## 2.16.1

**Editing a transfer no longer turns it round**
- Editing the receiving side of a transfer (the row on the account the money went to) turned the whole transfer round, even when only its description changed: the money then left the account it was sent to, and both balances were off by twice the amount
- On the receiving side, the button now reads **Edit transfer** and opens the transfer as it was entered, from the account that sent the money. Changing its amount, account, date or category from the receiving side is refused; deleting it still removes both sides
- **Data check › Transfers booked the other way round** lists the transfers this already happened to, and turns them back after taking a backup. Check the balances with your bank first. On a cross-currency transfer each side keeps its own amount

## 2.16.0

**Investments page**
- **Filter by owner and account.** The figures, holdings and trades all follow. The tab is in the address, so it can be linked to
- **Four figures instead of seven:** Value, Total return, Income over 12 months and Net invested. Fees and tax moved under Net invested
- **Total return** counts unrealised gains, realised gains and dividends, each shown. Selling at a gain no longer makes the gain disappear
- **One allocation chart,** by type then holding, in place of two pie charts and the ten Top Holdings cards
- **Closed holdings are hidden** behind "Show closed holdings", and the table is sorted by value
- **"Record trade"**, once, instead of an "Add Transaction" button that appeared twice and differed from the one in the top bar. The tab is now "Trades"
- Readable types: "Mutual fund", not "mutual_fund"

## 2.15.0

**Past values use the price of that day**
- A new price history keeps each quote and each trade's price by date. Net worth history values a past date at the latest price known on that date, not today's. A price rise no longer rewrites your history
- The upgrade starts the history from every past trade and your current quotes. Before the first daily refresh, a past date uses the price of your last trade

**Prices refresh on their own**
- Once a day, in the background, and it catches up after a restart. This sends the symbols of your holdings to Yahoo Finance. You can turn it off in Settings

**New Reports tab: Investments**
- Value at the end of the period, net contributed, market gain, dividends, realised gain, fees and tax. The figures add up
- Value against money contributed over time, a table of what each holding did, allocation at the end of the period and dividends by month
- Filter by owner, account and period. A gold account fed by transfers counts too, so the total matches net worth

**Other tabs**
- Monthly Summary shows the same "where the savings went" figures as Money Flow. Overview adds net invested and investment income

## 2.14.0

**Where the money went**
- **Money Flow** now shows what your savings became: **Invested**, **Loan capital repaid** and **Kept in cash**, as figures and in the diagram. When you used more than came in, the diagram shows it as "From money you already had"
- **Kept in cash** is corrected: it used to ignore loan capital. It now matches how much your cash really moved, apart from exchange rate differences on transfers between currencies
- **Realised gains** are shown on Money Flow

**Net worth, split**
- The dashboard card shows cash, investments and debts. Net Worth History draws cash and investments as separate lines
- An investment account without holdings, such as a gold account fed by transfers, keeps its value in net worth history. It used to count as 0 there

## 2.13.0

**Refunds: one window, one way**
- "Record refund" on an expense opens the same Add window as everywhere else, already on that expense
- **Refund and reimbursement are one form:** choose who you paid and which expense, then say who paid you back. It starts on the expense's recipient; change it for an insurer or an employer. Both were always recorded the same way
- A row written by a loan payment or a trade can no longer take a new refund. A refund made earlier can still be edited

**Loans**
- **One answer for when a loan ends:** the Debts page now reads its payoff date, payment count and remaining interest from the loan's schedule. The app used to work this out three ways, with three answers
- The schedule starts on the next payment day (or the start date of a loan not yet repaid) and splits each month exactly like a real payment
- The loan form no longer asks for simple or compound interest: both were calculated the same way

**Removed**
- A new loan no longer adds a subcategory under the old Debt category; its payments have their own under Debt Interest and Debt Principal
- New setups no longer have "Other Income › Refund". Rows already using it stay where they are
- Code nothing used any more: a second way of booking a loan payment on a transaction, a second payoff calculation, an old reports module and an unused holding summary

## 2.12.0

**Data check** (Backup page, new tab)
- Shows what no longer agrees in your data and repairs it in one click, without a shell. Each repair takes a backup first
- **Balances that disagree with their transactions:** rebuilds them, and clears the "before the account opened" flag from rows dated after it. Compare with your bank first: the numbers it would use are shown. The Recalculate Balances button on the Accounts page leaves flagged rows out, so it cannot make such a change on its own
- **Old loan payments counted as spending:** files them as interest and capital, so only the interest is spending
- **Old sales counted as income:** files them as capital and gain, so only the gain is income
- **Refunds on the wrong owner** and **rows pointing at deleted records**. Only rows carrying no money or position are deleted; a transaction or trade with a missing link is listed for you instead
- What only you can judge, such as a trade whose ledger row has another date, is listed but not changed

**Loan payments as one unit**
- A payment is recorded as a single operation: nothing is left behind if it fails
- **Payment History** can correct a payment (amount, date, type, account) or delete it. The cash and the loan change together; other payments keep their split
- Interest is worked out on what was owed on the payment's date, so a payment entered late is split correctly
- Deleting a payment before an account's opening date no longer credits cash that never left. Deleting a payment on a deleted loan no longer brings the loan back

**Transactions**
- Rows from a loan payment or a trade have a badge and a link to their page instead of Edit and Delete
- The category list no longer offers what only the app files rows under, such as a loan's own subcategory or Securities Purchase. Bank fees and other categories you use stay. A row already using one keeps it
- Auto-Categorize no longer learns from those rows

**Reconcile**
- One bank line now matches the two rows of a loan payment or of a sale
- Adding a bank line warns when money coming in gets an expense category, or money going out an income one

**Cents**
- Trades write whole cents, and rebuilding balances matches the transactions to the cent

## 2.11.1

**Accounts**
- Creating an account with an opening date no longer hangs for 30 seconds and fails. The opening checkpoint is saved with the account

**Loans**
- **Net worth history** starts from what is still owed and adds back the payments made since. It used to start from the original amount, so a loan entered part-way through its life showed too high
- A **deleted loan with a balance** leaves net worth history. A paid-off loan stays in it
- **The owner filter** keeps debts: a debt belongs to the owner of its linked account. Total debts used to drop to 0
- **Payment History** lists extra payments and payments on 0% loans, which were missing, and shows each payment's real total
- Extra payments no longer store interest that was never charged. The upgrade clears it from old payments
- A payment that would take a loan below zero is refused: "Only X left to repay"

**Linked rows are locked**
- The amount, account, date and category of a row written by a loan payment or a trade can no longer be changed or deleted from Transactions. Doing so moved the cash without moving the loan or the position. The message says why; description and tags stay editable
- A category holding such rows cannot change between expense, income and transfer on the Categories page
- **Known limit:** trades are corrected on the Investments page. Correcting a loan payment from Payment History arrives in the next version

**Investments**
- **Add Holding** refuses an investment account with no linked account and says so. It used to report success and lose the purchase
- Deleting a holding also removes the realised gain rows of its sales, which were left in the ledger after their cash had been reversed
- The page no longer overflows the screen below about 1590px

**Refunds**
- A refund counts for the owner of the expense unless you choose another one. `scripts/fix_refund_owners.py` lists old refunds on the wrong owner, and repairs them with `--apply`
- A month or category with more refunded than spent no longer looks like spending: the dashboard, the Transactions summary and the Reports charts keep the sign, so savings are right too

## 2.11.0

**Spending Trends: what changed, and whether it is a real change**
- Only **complete months** are compared. The month in progress is shown as "October 2026 so far", lighter in the chart, and is not compared (it used to make almost every category look like it was falling mid-month)
- Three figures at the top: the **usual month** (median of the complete months before the last one, so one holiday or yearly bill does not shift it), the **last complete month** with its difference, and the month so far
- **Spending per month:** stacked bars with the period's 6 biggest categories plus "Other", so each bar is the month's total. Amounts on the axis are readable (no more "0k"). With a category filter, the bars split by subcategory
- **What changed** replaces the cards that set the first month against the last: one row per category with the usual month, the last month, the difference in € and %, and a small line of its months, sorted by the difference in money (not by percentage)
- Each row says what kind of change it is: **Above / Below usual** (more than 20% and €10 away), **Rising / Falling** (the last 3 months all above / below the 3 before), **Occasional** (spent in half of the months or fewer, such as yearly bills), **New**, or **As usual**. The labels are explained under the table
- Clicking a row opens its transactions for the period
- Filtering by category no longer lists every other category as "stable 0%"
- The Spending Distribution chart is now below the table

## 2.10.1

**A subcategory is required**
- Saving a transaction without a subcategory always failed with a database error ("NOT NULL constraint failed"), although the form called it optional. The field is now marked required: picking a category says "Choose a subcategory" and "Add" stays off until one is chosen
- A category with no subcategory says so: "This category has no subcategory yet: add one on the Categories page"
- The refund and loan choices say what they need: "Choose refund or reimbursement", "Choose the loan"
- The server answers "Choose a subcategory" instead of the database error

## 2.10.0

**One "Add Transaction" window everywhere**
- The **Add** button in the top bar, the Transactions page (Add and Edit) and the Reconcile page now open the same window, with the same fields and rules: recipient, owner, tags, auto-categorize, transfers, refund/reimbursement and loan payment
- **Top bar:** the "Quick Add" window is gone. It had no Recipient field (transactions were saved without one), no transfers, refunds or loan payments, and did not refresh the dashboard. Like the Transactions page, the window now stays open after saving for the next entry, keeping the account, date and tags
- **Reconcile:** "Add" on a bank line opens the window filled in from the line (date, amount, recipient, description) on the account being reconciled, which cannot be changed there. It closes after saving and the line is marked as added. Transfers now ask for the destination account (before, a transfer could be saved with no other side), and loan payments are possible
- After any save, everything shown on screen is refreshed: balances, dashboard cards, budgets, prediction, debts
- An error always says why (for example a refund above what is left)

## 2.9.0

**Refunds, reimbursements and loan payments are chosen in the category list**
- The form no longer shows a refund switch or a "Loan Payment" field on every transaction. At the bottom of the category list, under **Special**, are **Refund / Reimbursement** and **Loan payment**; the form only changes when you pick one

**Refund or reimbursement: start from who you paid**
- Choose **Refund** or **Reimbursement** ("Refund or reimbursement?" explains the difference)
- **Refund:** "Refunded by": the shop or company. Its expenses that can still be refunded are listed; pick one
- **Reimbursement:** "Expense paid to": who you paid (the doctor…). Pick the expense, then fill in **Reimbursed by** (the insurer, the employer…)
- The amount box shows **"Max €20.00"**, the most that is left to refund on that expense; it disappears as you type, and more than that is refused straight away. The same in "Record refund" on an expense
- The same choice on the Reconcile page
- Editing a refund shows it as Refund / Reimbursement with its expense; its category cannot be changed there

**Loan payment from the transaction form is booked like on the Debts page**
- Pick the loan: the account defaults to the loan's account. Monthly payment: this month's interest as an expense (Debt Interest), the rest as capital repaid (Debt Principal). Extra payment: all capital
- It used to book the whole payment as one row in whatever category you chose, which counted the capital repaid as spending
- A payment from an account in another currency than the loan is refused

## 2.8.0

**Refunds and reimbursements**
- A refund is now recorded against the expense it pays back, instead of as "Other Income › Refund". It takes that expense's category and lowers its spending (and its budget) in the month the money arrives, on whichever account it arrives
- **Record refund** on an expense in the Transactions list: amount (what is left to refund), date, account and who paid back are filled in
- **"This is a refund or reimbursement"** in the Add Transaction form and on the Reconcile page: search the expense (last 12 months), and the category and amount follow it
- Several partial refunds may cover one expense, never more than its amount (compared in the expense's currency when the refund arrives in another)
- The list shows **Refund**, **Refunded €X** or **Fully refunded**; the expanded row links the refund and its expense
- An expense with refunds cannot be deleted until its refunds are; editing a refund keeps it within the expense and in its category, and moving the expense to another category moves its refunds too
- **"Refund or reimbursement?"** next to the fields explains the difference, on demand. Both are recorded the same way
- Your existing "Other Income › Refund/Reimbursement" entries stay as they are

**Income and expenses are counted by category everywhere**
- The dashboard, reports, budgets, predictions and alerts now count income and expenses by their category instead of by the amount's sign. So a refund lowers expenses instead of adding to income, and a sale of an investment at a loss lowers income instead of counting as an expense

**Fix**
- Editing a transaction with a description replaced its recipient with the description

## 2.7.1

**Net worth change shows the right period**
- The % on the Net Worth card was the change since the 1st of the current month, labelled "vs last month", and it was the same on every page and every month you looked at
- **Dashboard:** the card follows the month shown. Net worth at the end of that month (today for the current month), compared with the end of the month before. Going back to September shows September's figure and its change over September
- **Reports:** Net Worth and Total Assets follow the selected period and owner, as the change from the start of the period to its end ("since 1 Jan 2026"). A period that is over shows the figure at its end
- Transactions dated the 1st now count in their own month, not the month before

## 2.7.0

**Investments: fixes that affect your numbers**
- **Editing a trade works again.** Since 2.1.0 every edit of a buy, sale or dividend failed and nothing was saved. An edit now removes the old trade and adds the new one in one step, so an edited sale is booked exactly like a new one (capital returned + gain), instead of the whole proceeds as income next to the gain
- **Editing a holding no longer freezes its quantity.** Saving the holding dialog stored its quantity and price, which then overrode every later trade (buy 10, edit the notes, sell 5: still 10). A holding with trades now always takes its quantity and cost from them, and the dialog no longer offers to change them. Values frozen this way are cleared on the first start after updating; holdings without any trade keep what was entered
- **Price updates now update your balances.** "Update Prices" and the single refresh changed the price but not the investment account's balance, so net worth stayed on old prices until the next restart or trade
- **Quotes in another currency are converted** to the holding's currency, and a quote with no exchange rate is reported as failed instead of stored in the wrong currency. London prices quoted in pence are turned into pounds
- **A sale's gain uses the buys made up to the sale.** A later purchase used to change an earlier sale's capital/gain split; editing an earlier buy now re-splits the sales after it. The cash each sale brought in never changes
- **Buy fees are part of the cost** everywhere: Total Cost and Gain/Loss now agree with the gain booked on a sale. (If you do not enter fees, nothing changes)
- Moving a holding to another account now re-values the account it left

**Investments page**
- Holdings kept in another currency are shown in your display currency, with their per-share prices in their own currency; totals and the allocation chart no longer add different currencies together
- Holdings is the first tab and opens by default, then Transactions, then Securities
- The summary cards are the same as on the other pages and open the matching tab when clicked; the Dividends card shows the tax withheld
- Dividends are entered **net**: the form says "Amount received (net of tax)", and the tax withheld is recorded for your overview only. Dividends have no fees field
- A loading failure shows an error with a retry button, and empty tabs use the app's usual empty state

**Behind the scenes**
- Removed a debugging endpoint and an endpoint that could not work; the one-off dividend repair is now `scripts/fix_dividend_totals.py`

## 2.6.0

**Spending Prediction: the current month first**
- The dashboard card is now **Spending Prediction** and leads with the **month in progress**: what it is expected to total by month end, with a likely range that narrows as the month goes on, what is spent so far, the days left, and the bills still to come
- Budgets are compared with the **current month** first (spent so far, expected by month end), like Budget Overview, with next month's forecast as a second line
- **Next month** follows as its own section: the forecast, its range and measured accuracy, bills and variable spending, the bills expected (yearly ones included), and the breakdown by category
- Going back to a **past month** on the dashboard turns the card into a review: what that month was forecast (from the data before it) against what was actually spent, category by category, so you can see how far to trust the forecast

## 2.5.2

**The prediction and Budget Overview now agree**
- A budget set for **one owner** is compared with that owner's forecast only, as Budget Overview already did. The prediction compared it with the whole household's spending, so it could show a category over budget that Budget Overview showed within
- A budget is left out of a month outside its start and end dates
- The prediction's budget list is titled with the month it forecasts, and each budget also shows the **current month**: what is spent so far and what is expected by month end, the same period as Budget Overview. Budget Overview now says which month it shows ("September 2026 so far")

**Budget Overview fixes**
- Spending on the **last day of a month** was never counted towards any budget
- **Refunds** counted as more spending; they now reduce it
- A transaction assigned to a different owner than its account's counted for the account's owner; it now counts for the owner it is assigned to

## 2.5.1
- Dashboard › Monthly Summary: when you invest more than you saved in a month, the breakdown now says so, *"invested €3,000: €2,500 from this month's savings and €500 from money you already had"*, instead of showing a negative "kept in cash"
- The breakdown now compares savings with **net** investing: the capital a sale gives back, and money taken back out of an account such as a gold account, are subtracted. Selling one fund to buy another no longer looks like cash spent. Only the capital is subtracted, not the gain, which is income and already part of your savings. The Monthly Invested card still shows everything invested

## 2.5.0

**Next Month Prediction, rebuilt**
- **One-off purchases no longer inflate the forecast.** A €1,500 repair last month used to be predicted to happen again in full; variable spending is now averaged per category over the last 12 months, and a month more than three times a category's typical month counts as three times typical
- **Refunds lower the forecast** instead of raising it
- **Bills are recognised**: a recipient paid about once a month for a similar amount (rent, energy, subscriptions) is predicted at its usual amount, and follows a price change. Quarterly and yearly bills (insurance, car tax) are predicted **in the month they fall due** instead of being spread over every month. A cancelled subscription stops counting
- **Accuracy is measured, not guessed**: the forecast is replayed on each of the last six months, using only what came before it, and the dashboard shows how far off it usually is ("usually within ±€X") and a likely range. Hover the badge to see each month's forecast against what was actually spent. The old "confidence" percentage was a formula and is gone
- **Budgets are compared per category**, only for the categories that have one, and the ones forecast over budget are named. Before, the whole forecast was compared with the sum of your budgets, so a single Food budget was "exceeded" by the rent
- **Bills expected** next month are listed with their usual day
- **This month so far**: what you have spent, what is still expected by month end, and which bills have not come yet
- With two years of history, a mild same-month-last-year adjustment (−20% to +30%) is applied to variable spending
- Pending transactions are left out: they have not happened yet

## 2.4.1
- **Monthly Savings** is back to income − expenses. Investing is one use of what you saved, not something taken out of it: moving money into an investment leaves your net worth unchanged, so it should not make a month look less thrifty. (2.4.0 briefly subtracted investments too)
- The dashboard's Monthly Summary shows where the savings went: *of which invested* and *kept in cash*
- Clicking **Monthly Savings** lists the income and expenses behind it, with the calculation in the banner

## 2.4.0

**Fixes that affect your data**
- An investment account with no holdings, such as a gold account you transfer money into, was reset to **0** at every start and every "Recalculate Balances", so net worth left out everything in it. Such an account now keeps the balance of what was transferred in and out. The first start after updating restores it automatically; nothing was lost, the transfers were all still there
- The balance check (`scripts/check_integrity.py`) now covers those accounts too. Investment accounts with holdings are still valued at the market price of what they hold

**Monthly Invested and Monthly Savings**
- **Monthly Invested** now also counts transfers into an investment account without holdings (the gold account above), on top of the buys recorded on the Investments page. Transfers into an account with holdings are still left out, since the buys they fund are already counted
- **Monthly Savings** is now what is left once spending *and* investing are taken out: income − (expenses + invested). It used to be income − expenses. The dashboard's Monthly Summary shows the four figures side by side
- **Monthly Expenses** never includes investment money: buys, their fees and transfers towards investments are not expenses
- Clicking **Monthly Invested** lists the counted buys and transfers; clicking **Monthly Savings** lists income, expenses and investments, with the calculation spelled out in the banner

## 2.3.0

**Dashboard cards open what they add up**
- Click **Monthly Income**, **Monthly Expenses** or **Monthly Savings** to open the Transactions page for that month, filtered to exactly the transactions the card counts. A banner above the list names the card and repeats its total, so you can check one against the other
- Click **Monthly Invested** to see the investment buys it counts (the cash side of each buy recorded on the Investments page, fees and tax included). A second view, **Transfers not counted**, lists money you sent towards investments that the card ignores: transfers into an investment account or its cash account, and transactions filed under the Investments category by hand. If a buy has no cash transaction to show, the banner says how many
- Click **Net Worth** to open the Accounts page
- Cards can also be opened from the keyboard

## 2.2.2
- Reports › Tag Reports: the transactions table now shows each transaction's **recipient**, its **category and subcategory** (e.g. "Transport › Fuel") instead of only "expense" or "income", and its **account**, which was always empty

## 2.2.1
- Sidebar: the section headings (Core, Planning, Assets, Analysis, System) now fold and unfold with a click. Folded sections are remembered in your browser across visits
- When the page you are on sits in a folded section, that section's heading is highlighted so you can still see where you are
- The icons-only sidebar is unchanged and always shows every page

## 2.2.0

**Recipients page**
- A new **Recipients** page in the sidebar (under Core) replaces the Payees section at the bottom of Categories. It lists every recipient with its number of transactions and when it was last used
- Recipients can be **added** before any transaction uses them, and they are offered in the transaction form straight away
- **Rename** a recipient across all its transactions, or **merge** it into another one. Both show a preview of what will change and wait for confirmation
- **Delete** a recipient that no transaction uses. A recipient still in use cannot be deleted: merge it into another one first
- **View transactions** opens the Transactions page filtered on that recipient

**"Lidl" and "LIDL" are the same recipient**
- Recipients no longer depend on capitalisation. Typing "LIDL" or "lidl" in a new or edited transaction files it under the existing "Lidl"
- Transactions saved before this update may still use several spellings. The Recipients page flags them; **Review and unify** shows each group and the spelling it will keep (the most used), then rewrites them once you confirm. Only the label changes: amounts, accounts and balances are not affected

**Left untouched**
- Transfers, investment trades and debt payments use an account, holding or creditor name as their recipient. They are not listed on the Recipients page, and no rename, merge or unify ever changes them. The transaction form still offers those names as before

## 2.1.0

**Fixes that affect your data**
- Transfers: changing a transfer's destination account left the mirror transaction attached to the *old* account while the money moved to the new one. Balances looked right until "Recalculate Balances" rebuilt them from the ledger and sent the amount back to the wrong account
- Foreign key constraints are now enforced. They were declared in the schema from the very first version but SQLite ignored them, so deleting an account left its transactions orphaned and deleting a user left their MFA backup codes behind. Enforcing them uncovered three deletion-ordering bugs, now fixed
- Transaction and investment writes are atomic. A failure part-way through an edit previously committed the half that had already run — in one case reversing an account's balance without applying the replacement, making the amount disappear
- "Fix missing transfer transactions" no longer leaves the books inconsistent: it used to insert the missing row without updating any balance, adding a second drifting account for every one it repaired
- Balance drift is now detectable. `scripts/check_integrity.py` reports any account whose stored balance disagrees with its own ledger, alongside referential integrity violations

**Reports**
- Multi-currency reports over past periods converted at *today's* exchange rate. Rates are now recorded with an effective date and conversions use the rate that applied on the transaction's own date
- Transactions can be exported to CSV (`Date, Account, Payee, Description, Category, Subcategory, Amount, Currency, Tags, Confirmed`)

**Performance and responsiveness**
- The API no longer freezes while prices update. Every request used to run on a single thread, so a bulk price refresh — minutes of network calls — blocked the whole application. It now runs in the background with live progress
- Startup is faster: the database schema was being created and migration-checked fifteen times on every launch, once per API module. Noticeable on Raspberry Pi

**Security**
- The add-on shipped a default JWT secret published in this repository, meaning anyone could forge an administrator session. A random secret is now generated on first start and kept across restarts
- Email alert and WebDAV backup passwords can be set in the add-on configuration. They were previously only readable from environment variables the add-on had no way to set, so both features were configurable but inoperative
- Disabling a user account now takes effect immediately instead of when their token expired
- Backup downloads require an administrator, matching every other backup operation
- The forced password change after a first login or an admin reset now actually happens
- Login history records the client address and browser, which were always empty

**Under the hood**
- 172 automated tests, from none that could run
- Runtime files (database, backups, trained model) all derive from one configured location instead of being written wherever the app happened to be started from

## 2.0.61
- Transactions: fixed the **Total Income**, **Total Expenses** and **Net Change** cards showing figures that disagreed with the Dashboard. They were summed from the transactions *visible on the current page* (25/50/100 rows), so the totals changed every time you turned a page or switched page size. They now cover every transaction matching the active filters, regardless of pagination
- Transactions: those same cards now convert foreign-currency amounts to your display currency instead of adding raw amounts together and labelling the result EUR — DKK and SEK transactions were previously counted at face value (e.g. 3,695 DKK added as 3,695 EUR instead of ~495 EUR)
- Transactions: **Net Change** is now displayed signed — a negative net change previously rendered as a positive amount, with only the icon colour indicating the loss
- Transactions API: `GET /api/transactions/stats/summary` accepts the full filter set (`owner_id`, `type_id`, `subtype_id`, `recipient`, `tags`) alongside the existing `start_date`/`end_date`/`account_id`, so summary totals can mirror any transaction list view. Existing callers are unaffected
- Performance: the summary endpoint loads all exchange rates in one query instead of running two SQL lookups per transaction while converting

## 2.0.60
- Reports: every time filter on the page now offers a **Custom Range** option with start/end date pickers, matching the Overview filter that already had one. This covers Spending Trends, Monthly Summary, Net Worth History, By Category and Money Flow
- Reports: on Monthly Summary and Money Flow, "Custom Range" sits at the end of the month dropdown; picking it hides the year selector, since an explicit range supersedes it
- Reports: the date inputs only apply a complete 4-digit-year date, and only after you pause typing — the same guard the Overview filter uses, so a half-typed year never triggers a refetch
- Reports API: `spending-trends`, `net-worth/trend`, `category-breakdown`, `monthly-summary` and `year-by-year` all accept `start_date`/`end_date`, which override the `months`/`year` presets. Existing preset behaviour is unchanged
- Note: budget-vs-actual is defined per calendar month, so it is omitted from a Monthly Summary custom range

## 2.0.59
- Reports: removed the subcategory outer ring from the category charts entirely — "Spending by Category" (Overview), "Spending Distribution" (Spending Trends), "Category Distribution" (Monthly Summary) and the Tag report chart are now a single ring of main categories that never changes shape on hover
- Reports: the subcategory split is read from the hover panel instead. Hovering a category shows its amount and share of the total, then each subcategory with its amount and share of the category (up to 12, then "+N more")
- Reports: the hover panel is no longer see-through. It now uses the app's popover style — opaque `background-paper`, app border, rounded corners and the glass shadow — matching the dropdown menus rather than the translucent card surface
- Note: with no outer ring, clicking a chart segment now always filters Transactions on the whole category. To drill into a single subcategory use the **By Category** tab, the expandable Monthly Summary rows, or the Subcategory filter on the Transactions page

## 2.0.58 
-outer ring subcategory fix

## 2.0.57 
  - mix in the 2.0.56

## 2.0.56
- Reports: every category breakdown now includes the **subcategory** level, not just the main category. This covers "Spending by Category" (Overview), "Spending Distribution" (Spending Trends), "Category Distribution" (Monthly Summary) and the Tag report chart. The Year-by-Year tab already had this
- Reports: those charts stay a single clean ring of main categories — hovering a category expands **just that one** into an outer ring of its subcategories, and it collapses again when you move off the chart. The tooltip lists the same split with amounts and each subcategory's share; hovering a subcategory shows its share of its parent category
- Reports: new **By Category** tab — pick one category and a period (3/6/12/24 months) and get its own report: total, monthly average, transaction count, subcategory count; a subcategory distribution chart and table (amount, transaction count, share); and a monthly trend stacked by subcategory
- Reports: "Top Spending Categories" (Monthly Summary) rows are now expandable to show each subcategory's amount and share of total
- Reports: clicking a chart segment drills through to Transactions filtered on that exact subcategory (clicking a category arc still filters on the whole category)
- Transactions: added a **Subcategory** filter next to the Category filter. The `subtype_id` API filter was previously accepted but silently ignored by the query layer, so it never actually filtered anything
- Investments: fixed "Update all prices" returning a 504 timeout in the browser. The 2.0.54 delay pushed the run past nginx's 60s limit; raised the `/api` `proxy_read_timeout` to 300s and made each lookup much faster (see below)
- Investments: price lookup now tries the working proxy path **first** instead of after ~5 doomed direct-Yahoo calls (the host's direct Yahoo access is rate-limited/blocked). This removes the repeated "History is empty" / `429 Too Many Requests` log noise and cuts each lookup to a single request, so the bulk update finishes well within the timeout. Reduced the inter-request delay default to 0.3s
- Investments: holdings with no Yahoo data (HTTP 404) now fail fast and log a clear "manual price entry required" message instead of a misleading 429. Investigation confirmed the holdings that don't auto-update (LYP7.F, AGQUALA.PA, CARINVT.PA, HMGDECC.PA, HMGGLTC.PA, HMGJPNC.PA, INEXESA, JPMEEQA, SOGEJAH, SXAPEX.F — French mutual funds) genuinely have no price on Yahoo and must be entered manually; this was never a rate-limit issue

## 2.0.54
- Investments: the transactions list now shows the holding's **name** instead of its ticker symbol (both the desktop table and the mobile cards), falling back to the symbol when no name is set
- Investments: fixed "Update all prices" failing for many holdings with Yahoo `429 Too Many Requests` errors. The bulk update fired all requests back-to-back and tripped Yahoo's rate limit partway through. Now adds a configurable delay between holdings (`PRICE_UPDATE_DELAY_SECONDS`, default 1.0s) and retries the price fetch with backoff on 429. Note: some French mutual funds (HMG*, AGQUALA.PA, etc.) have no data on Yahoo's chart endpoint and still require manual price entry

## 2.0.53
- Reconcile: amounts now display in the selected account's currency (CSV vs system balances, the Missing/Not-in-CSV/Linked tables, and the Link dialog) instead of always using the global display currency — so reconciling a DKK, SEK, etc. account shows the right currency

## 2.0.52
- Transactions: fixed the filter panel's dropdowns (Recipient/Tags autocomplete) rendering *behind* the transaction list, where they couldn't be seen or clicked — the panel's `backdrop-blur` was trapping the dropdown's stacking context. The filter card now sits above the list (but below the sticky header)
- Reports: fixed custom date-range inputs applying a partial year while typing — entering `2026` previously refetched with years `0002`/`0020`/`0202` before you finished. The inputs now commit only a complete 4-digit-year date, and only after you pause typing. Applies to both the main report filter and the Tag Reports tab

## 2.0.51
- Reconcile: widened the "Link to Existing Transaction" dialog to its full size so the candidate list fits without horizontal scrolling
- Reconcile: the Link candidate window now spans ±7 days (was ±3) so transactions recorded a few days off from the bank's date still appear in the picker
- Reconcile: Revolut imports now use the `Completed Date` (settlement) as the transaction date instead of the `Started Date`, falling back to `Started Date` when empty. Month-boundary direct debits start a few days before they settle and are recorded on the settlement date, so this matches more transactions automatically (verified against a real statement: 75/86 auto-matched, up from 70)

## 2.0.50
- Reconcile: bank CSV import now auto-detects and supports **Revolut** exports in addition to Trade Republic. The format is detected from the header row, so no manual selection is needed. Revolut handling: maps Revolut's column layout, parses US-format amounts (`3552.42`), uses the `Started Date` as the transaction date, keeps only `COMPLETED` rows, and skips rows whose currency doesn't match the account
- Reconcile: when a Revolut export mixes the main **Current** account with a savings pot (e.g. "Instant Access Savings", which appears as `Product=Deposit`), only the `Current` rows are used so the pot's mirror transfers don't appear as phantom "missing" entries. A savings-only export still imports normally
- Reconcile: the "Link" candidate list now shows **all** system transactions within ±3 days of the bank row's date (not just unmatched ones), so a transaction the auto-matcher paired to the wrong row can still be selected; candidates already matched elsewhere are badged "already matched"
- Reconcile: fixed the Link dialog rendering clipped/cut off — the candidate picker is now a clean scrollable list instead of a full-bleed table

## 2.0.49
- Build: fixed add-on failing to build/update — the `ghcr.io/home-assistant/*-base:latest` image moved to Python 3.14, for which the pinned `pydantic-core==2.14.6` has no wheel and fails to compile from source (`ForwardRef._evaluate() missing ... 'recursive_guard'`). Added `build.yaml` pinning the base image to Alpine 3.21 (Python 3.12), the environment the pinned dependencies are known to build in
- Logging: backend (FastAPI/uvicorn) and nginx logs now stream to the container's stdout/stderr, so they appear live in the Home Assistant add-on **Log** tab. Previously they were written to files inside the container (`/var/log/*.log`) and were invisible in HA, making issues like failed investment updates hard to diagnose. supervisord now forwards each program to `/dev/fd/1` / `/dev/fd/2` (rotation disabled), and nginx logs to `/dev/stdout` / `/dev/stderr`

## 2.0.48
- Reconcile: added "Link" action on "Missing from System" rows — manually match a bank CSV row to an existing system transaction the auto-matcher missed (e.g. amount or date differs), instead of creating a duplicate via "Add". The link dialog lists unmatched system transactions sorted by closeness (amount delta, then date delta) with a search box
- Reconcile: linked pairs are removed from both the "Missing from System" and "Not in Bank Statement" lists, shown in a new "Linked" review section with an Unlink option, and counted in the Summary and Complete dialog. Linking is session-only and does not modify the stored transaction

## 2.0.47
- Reconcile: fixed 1-day date mismatch when matching Trade Republic CSV transactions — parser now uses the `datetime` column (execution timestamp) instead of `date` (settlement/booking date), so CSV dates align with what appears in the banking app
- Reconcile: fixed silent match failure when a system transaction has a null date — tolerance loop now catches `TypeError` in addition to `ValueError`

## 2.0.46
- Reconcile: fixed category dropdown being empty in the "Add Transaction" dialog — query was returning the full response object instead of the categories array, and field references used `.types` instead of the correct `.categories` key

## 2.0.45
- Reconcile: fixed CSV parse errors when uploading a Trade Republic export — date parser now accepts ISO format (`2026-02-01`) in addition to the existing French format (`01 janv. 2026`)

## 2.0.44
- Reports: charts are now interactive — clicking a bar, pie slice, or sunburst segment navigates to the Transactions page with matching filters (date range + category) pre-applied automatically
- Reports: "Income vs Expenses" bar chart navigates to transactions for the current date range on click; "Spending by Category" pie and "Category Distribution" pie (Monthly tab) filter by both date range and the clicked category; "Spending Distribution" sunburst (Trends tab) filters by the trend period and the clicked category
- Transactions: added "Filtered from Reports" banner when arriving from a chart click, with a quick-clear button to reset the pre-applied filters

## 2.0.43
- Fix currency conversion: investment monthly summary (`GET /api/investments/monthly`) now converts each transaction's amount, fees, and tax to the display currency before summing — previously raw amounts from different currencies were added together (e.g. 300 EUR + 7.5 DKK = 307.5 instead of ~301 EUR)
- Fix currency conversion: daily spending alert now converts each transaction to the display currency before comparing against the alert threshold
- Fix currency conversion: tag report (`get_tag_report`) now converts all amounts — totals, and all breakdowns by category, account, month, and envelope — to the display currency; envelope transaction query also gains the account currency field needed for conversion
- Transactions: pre-apply filters when navigating from the Reports page (category, date range passed via router state)

## 2.0.42
- Transactions: added optional "Loan Payment" dropdown to the add-transaction form — selecting a debt automatically records the payment in the Debts page (balance updated, payment history populated, debt marked paid off if balance reaches zero)
- Debts: payment history now refreshes immediately after a linked transaction is created; notes column correctly falls back to transaction description
- Reconcile: account selector now shows the currency code alongside the bank and account name

## 2.0.41
- Admin user management: added ability for administrators to reset another user's password from Security > User Management (key icon in the row); optional "require change on next login" toggle; resetting clears account lockout and failed-attempt counters so the user can sign in immediately

## 2.0.34
- Moved the user management to the security page


## 2.0.33
- Fix Bugs

## 2.0.32
- Fix Bugs

## 2.0.31
- Transaction form: added Owner selector — transactions can now be assigned to any owner independently of the account's owner; the owner selector filters the account list for convenience but is not restricted by it
- Database: added nullable `owner_id` column to `transactions` table (auto-migrated on startup); existing transactions inherit their owner from the account via `COALESCE(t.owner_id, a.owner_id)`
- API: `TransactionCreate` and `TransactionUpdate` now accept an optional `owner_id` field; `GET /transactions` owner filter now matches on the effective owner (transaction's own or account's)
- Frontend: owner selector in the create/edit form is independent — selecting an owner filters the account dropdown but does not prevent choosing an account from a different owner; pre-fills correctly when editing

## 2.0.29
- Improvement investment allocation chart: display by name instead of symbol, labels shown directly on slices with leader lines (legend removed)

### Auto-Categorize fixes
- Training now uses `destinataire + description` concatenated — matches what the frontend sends at prediction time (was training on description only, predicting on recipient: field mismatch)
- Training now uses `get_transactions_for_prediction()` (LEFT JOIN on subtypes) instead of `get_transactions()` (INNER JOIN) — transactions without a subcategory were silently excluded from training
- `type_id` and `subtype_id` added to `get_transactions_for_prediction()` SELECT — were missing, causing all training rows to be skipped silently
- Fixed `months=0` option to retrieve full transaction history for training (previously always limited to 6 months)
- Added threading lock around lazy training to prevent race condition and model file corruption under concurrent requests
- Adaptive `min_df` in TfidfVectorizer (5% of corpus, capped 1–5) — fixed-value `min_df=2` was discarding most merchant names in small datasets
- Model path now uses absolute `PROJECT_ROOT` path instead of relative `"data/categorizer_model.pkl"`
- Categorizer status endpoint now returns `new_since_training` count; Settings page shows a staleness warning when >50 new categorized transactions have been added since last training
- Auto-categorize button now enables when recipient OR description is filled (was requiring recipient only)
- Confidence badge displayed after auto-categorize fills category fields (green ≥70%, amber ≥40%, red <40%)
- All transaction mutations (create, update, delete) now invalidate the `spending-prediction` cache

### Spending Prediction fixes
- Fixed critical sign bug: expenses stored as negative amounts were hitting `max(0, base_prediction)` and returning 0 — switched to `abs()` throughout (`predict_monthly_spending`, `predict_category_spending`, `detect_anomalies`, `get_spending_forecast`)
- `future_recurring` was hardcoded `[]` — now queries active recurring expense templates and estimates next-month amounts by recurrence pattern (daily/weekly/bi-weekly/monthly/quarterly/yearly)
- Prediction now filters to display currency before regression — was mixing EUR/DKK/etc amounts as raw numbers
- Division-by-zero guard added to linear regression denominator
- Explicit low-confidence values for 1-month (0.1) and 2-month (0.2) datasets instead of implicit 0.3
- Budget comparison `percentage` returns `null` when total_budget is 0 (was returning contradictory `over_budget: true` + `percentage: 0`)
- Dashboard prediction card now shows trend direction, budget comparison bar (green/red), and top-5 category breakdown with progress bars
- Category breakdown (`predict_category_spending`) now included in prediction API response

## 2.0.28
- UI improvements: sidebar navigation grouping, notification bell in header, global quick-add transaction button, dashboard month navigator, shared components (KPICard, PageHeader, EmptyState, QueryError), chart context stats, stronger card contrast, locale-aware currency formatting

## 2.0.27

### Bug Fixes
- Fix monthly summary off-by-one: transactions on the 1st of the next month no longer leak into the current month (December boundary also fixed)
- Fix investment purchases (`Investments` type) reclassified as `transfer` — buy transactions no longer inflate monthly expenses
- Fix budget mid-month start: budgets starting part-way through a month now appear correctly in that month's report
- Fix `update_transaction`: marking a transaction as `is_historical` now correctly reverses its balance impact
- Fix `update_recurring_template` whitelist: `recurrence_interval`, `day_of_month`, and `name` fields are now updatable
- Fix extra debt payment logic: `payment_type=extra` now correctly sets `interest_paid=0`
- Fix debt payment `transaction_id` made optional — API always provides it; direct DB calls no longer require it
- Fix `add_envelope_transaction`: `transaction_date` now defaults to today when not provided (at DB layer, not just API layer)
- Fix `get_exchange_rates_map` to use read-only connection (`commit=False`)
- Fix transaction pagination: `offset=0` and `limit=0` now handled correctly (falsy-zero check replaced)
- Fix transfer mirror sync: updating `transfer_account_id` on source transaction now updates the mirror's back-reference
- Fix auth register endpoint: real error message from `create_user` now returned instead of generic text
- Fix bulk transaction endpoint: missing account now returns per-row error instead of silently defaulting to EUR
- Fix `_init_database` connection leak: body now wrapped in `try/finally conn.close()`

### Schema Migrations (auto-applied on startup, backward compatible)
- Add `transfer_amount` column to `transactions` table
- Make `debt_payments.transaction_id` nullable (was `NOT NULL`; existing data preserved)
- Add `notes` column to `debt_payments` table

### Features
- Add **Monthly Investments** KPI card on the Dashboard (amber, with month-over-month change indicator)
- New `/api/investments/monthly` endpoint returning total invested, sold, dividends, and net cash flow

## 2.0.26
- Fix stastic for transfer double entry

## 2.0.25
- Fix scripts for migration

## 2.0.24
- Fix scripts for migration

## 2.0.23
- Fix envelope transaction history
- Fix Recipient Filter
- Created double netry for transfer + script for migrqtion of preexisting 

## 2.0.22
-Fix conversion bug in the debts 

## 2.0.21
-Fix conversion bug in the debts 

## 2.0.20
-Fix bugs

## 2.0.19
- Fix bugs from previous version 

## 2.0.18

### Performance
- Lazy-load all page components with React `Suspense` for faster initial load
- Add `staleTime` / `gcTime` to React Query client and per-query caches to reduce redundant API calls
- Add Vite `manualChunks` for vendor code splitting (react, recharts, nivo, radix-ui, forms)

### Security
- Add JWT refresh token flow with automatic silent renewal and request queuing
- Reject refresh and MFA-pending tokens used as access tokens
- Add security headers middleware (CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy)
- Disable FastAPI docs/redoc in production by default
- Whitelist allowed columns in `update_type` / `update_subtype` to prevent SQL injection
- Prevent directory traversal in backup download endpoint
- Restrict backup restore and delete to admin users only
- Remove SMTP password from persisted config; use `SMTP_PASSWORD` env var instead
- Generate random default admin password instead of hardcoded "admin"; support `ADMIN_DEFAULT_PASSWORD` env var
- Enforce password strength validation via `validators.py`
- Remove unused session management code from `auth.py`

### Features
- Add manual alert check endpoint (`POST /alerts/check`) for budget and daily spending alerts
- Add server-side transaction pagination (`limit`/`offset` filters and `count_transactions`)
- Add `BackupPage` as a dedicated page for backup management
- Add `useBreakpoint` hook for responsive breakpoint detection
- Add `transaction_id` column to envelope transactions for virtual linking

### Bug Fixes
- Fix same-currency transfer balance calculation (use `abs(amount)` for destination account)
- Simplify balance impact calculation — amounts are already signed, remove redundant category branching
- Fix `datetime.utcnow()` deprecation — use `datetime.now(timezone.utc)`

### UI/UX
- Mobile-responsive card layout for accounts, debts, investments, recurring, reconcile, and reports pages
- Collapsible account cards on mobile with expand/collapse chevron
- Improved responsive grid layouts and tab wrapping across pages
- Updated dialog and tab component styling

## 2.0.17

- Adding Reconcilation
- Fixing currency
- Other small fixes

## 2.0.16

- Fix visual
- Add money flow
- Fix recurring transactions

## 2.0.15

- Add MFA support
- Fix password change flow
- Fix admin user 

## 2.0.14

- Fix budget bug with mutli-currency transactions
- Fix recurring transactions value bugs
- Fix validation of account balance UI/UX

## 2.0.13

- Update dockerfile

## 2.0.12

- Update visual of Report, Dashboard and Transaction page
- Fix Networth report issue 

## 2.0.11

- Allow recurring templates to omit description, recipient, and subtype values while keeping database inserts safe.
- Confirm pending transactions through full add-transaction logic and reject them from the pending queue.
- Add recipient autocomplete, clearer pending transaction details, and toast feedback to the recurring templates UI.
- Refine transactions detail card styling.

## 2.0.10

- Add KPI summary cards and refreshed headers for Transactions and Work Hours pages, plus improved empty-state UX.
- Include income totals in spending trends responses and tighten debug setting updates to admin users only.
- Require `JWT_SECRET_KEY` at startup and standardize DB path defaults to the project data directory.
- Add `.env.example`, a migration script for optional envelope transaction accounts, and move diagnostics into `app/tools`.

## 2.0.9

### Critical Bug Fixes
- **Fix transfer sign convention**: Transfers now correctly stored as negative (money leaving source account), resolving the critical bug where transfers were incorrectly increasing both source and destination account balances
- Fix balance calculation logic in `investigate_account` to use correct sign conventions
- Fix hardcoded EUR currency - now uses account's actual currency
- Fix `destinataire` NULL constraint handling in transaction updates
- Remove duplicate `recalculate-balances` route implementation

### UI Modernization
- **Complete visual redesign** with modern glass morphism aesthetic across all 13 pages
- Enhanced card styling with `bg-card/50 backdrop-blur-sm` for glass effect
- Consistent rounded corners (`rounded-xl`) and improved padding (`p-6`)
- Modern borders (`border border-border`) throughout the application

### Dashboard Enhancements
- Converted income visualization to animated Nivo donut chart
- Added Sankey flow diagram for money distribution visualization
- Real delta calculations comparing current vs previous month
- Gradient background effects on KPI cards
- Sparkline trends for account balances
- Modernized Budget Overview section with enhanced bar charts and progress cards

### Charts & Visualizations
- Updated all Recharts components with modern styling:
  - Clean CartesianGrid with subtle stroke (`#2a2a2a`) and opacity
  - Removed tick and axis lines for cleaner appearance
  - Dark tooltips with rounded corners (`#0a0a0a` background)
  - Circle icon legends with better padding
  - Increased bar radius (6px) for smoother corners
- Fixed spending data display in ReportsPage pie charts (added `Math.abs()` for negative values)
- Enhanced MetricCard component across Reports page

### New Features
- **Toast notification system**: New ToastContext and Toast component for user feedback
- **Debug settings**: Added auto-recalculate and API logging preferences in Settings page
- **Balance recalculation**: New API endpoint and UI feature in Accounts page to fix balance drift
- Added validation requiring investment accounts to have linked accounts
- Enhanced error handlers in TransactionsPage mutations for better UX
- Improved investment transaction error logging

### Backend Improvements
- Added balance recalculation utilities and safe update methods to `database.py`
- Enhanced `POST /accounts/recalculate-balances` API endpoint
- Improved investment transaction handling with proper sign conventions
- Added debug settings support for per-user preferences
- Expanded database utilities with safe update methods
- Database concurrency safeguards (WAL + busy timeout)

### New Dependencies
- `@nivo/pie`, `@nivo/sankey`, `@nivo/sunburst` - Modern chart visualizations
- `@tremor/react` - Fintech-focused UI component library
- Updated Tailwind configuration to support Tremor components

### Utility Scripts
- `fix_investment_transaction_signs.py`: Data correction script for investment transactions
- `recalculate_balances.py`: Database maintenance script for balance recalculation
- `debug_account.py`: Debugging utility for account issues

### Documentation
- Updated `CLAUDE.md` with balance management architecture
- Documented transaction sign conventions
- Added debug settings documentation

## 2.0.8

- Improve transaction and transfer handling (cross-currency transfers, recipient fields, and balance recalculation fixes).
- Expand investment tracking with taxes/fees and more resilient price updates.
- Refine reporting and dashboard calculations to exclude transfers from income/expense totals.
- Update UI flows for transactions, investments, and account selectors.
- Add database concurrency safeguards (WAL + busy timeout) and new schema migrations.

## 2.0.7

- Backup importation and downloads option

## 2.0.6

- Add a display-currency preference and apply it across dashboard, reports, and account summaries.
- Convert account summaries, transaction summaries, and key reports to the preferred display currency using the currencies table rates.
- Keep spending-by-category payloads backward compatible and restore the add-on DB path default.
- Show account names in the accounts list, selector, and balance validation dialog.

## 2.0.5

- Sync frontend with latest app changes: drop unused MUI theme/dependencies and rely on the shadcn/Tailwind stack.
- Fix password change flow by sending the correct payload keys and surfacing validation errors from the API.
- Refresh frontend docs to reflect the current UI stack.

## 2.0.4

- Allow explicit account names with validation and sensible defaults; record opening balances correctly when creating accounts.
- Add bank/owner update support in the backend and expose edit actions in the accounts UI.
- Refresh frontend setup script messaging for the Vite dev port.

## 2.0.3

- Fix frontend API base URL so requests hit `/api/...` (avoid `/api/api/...` 404s).
- Make Docker build ARG `VITE_API_URL` default empty; set per-environment as needed.

## 2.0.2

- Sync backend and frontend with latest `myfinanceapp` updates (auth fixes, UI tweaks, API enhancements).
- Standardize database path to `/app/data/finance.db` for add-on runtime.
- Add uvicorn log configuration and align supervisor command with main app startup flags.
- Update nginx to stream logs to stdout/stderr and expose FastAPI docs via port 8501.

## 2.0.1

- Fix login failing with `404 Not Found` caused by frontend requesting `/api/api/...` endpoints.

## 2.0.0

- Initial release.
