# Catalog review (not customer-facing)

What each unpublished title still needs. This file is outside `app/`, so the site never serves it.
Supplier costs must never be added here.

## Status, 2026-12-30

- **384 books**, one entry for every ISBN on the supplier orders. No duplicates and none missing.
- **218 published**, each with a confirmed retail price, delivered stock, and a checked cover.
- **166 in review**, never shown to customers: 64 need a price, 86 never shipped,
  16 are on the way.

Published prices come from the client's lists or the retail column of the order export. Published stock
is the quantity delivered, not a shelf count.

The 70 titles on Book Depot order 66FC233S8TZ36Y8 were checked again on 2026-12-30: each is here once, with a
2 to 3 sentence description checked against the publisher's text. Drafts now carry their format in
`binding`. When you publish one, give it a priced entry in `formats` and remove `binding`.

## Orders

| Supplier | Order | Lines | Titles | Copies ordered | Copies delivered | In shop | Draft |
|---|---|---|---|---|---|---|---|
| Book Depot | 66FC233S8TZ36Y8 | 71 | 70 | 254 | 253 | 5 | 65 |
| Book Depot (Oct 19) | Z9775SNW855333S | 106 | 106 | not shown | 0 | 3 | 103 |
| Macmillan Publishers | 8A9CGBZC33 | 89 | 89 | 102 | 102 | 89 | 0 |
| Ingram Publisher Services | 8ZJUG6F5QP | 19 | 19 | 29 | 29 | 19 | 0 |
| Barefoot Books | 68SGJE4QPW | 51 | 51 | 51 | 51 | 51 | 0 |
| HarperCollins Focus | SBYNNEBTUY | 16 | 16 | 34 | 0 | 0 | 16 |
| Abrams | Y2D876UY5M | 8 | 8 | 10 | 10 | 8 | 0 |
| Simon & Schuster | 3JX9ETV26G | 51 | 51 | 69 | 69 | 51 | 0 |

- The count on a Faire order card is the number of lines, not copies.
- A title on two orders is counted under both, so the columns add up to more than 384.
- The October 19 Book Depot order shows 0 shipped on every line. It may have been replaced by the
  November 1 order. Ask before using it.
- HarperCollins Focus is still processing, estimated delivery January 2 to 11.

## Open questions

- **Speak to Me of Home** (9781250759368): the invoice bills two lines of 2, so 4 copies. Count them.
- **Invisible Girl** (9781982137342): the client's list says $18.99, the newer export says $19.00. The site uses $18.99.
- **Format unknown**: Babylonia (9781443474917) and The Call of the Wild (9781926444185). Check the books in hand. Sellers
  describe The Call of the Wild both as leatherette and as a trade paperback.
- **The Off the Page tee**: retail price (the site shows a sample $28.00) and how many in each size.
- **Every book in the shop**: any copies already sold in person, lost, or set aside.
- **No clean cover found (7)**: Jack and the Beanstalk (Fairy Tale Pop-Up Book) (9781839236990); A Murder in Paris (9781443470209); Pride and Prejudice (Paper Mill Press Classics) (9781926444239); Sense and Sensibility (Paper Mill Press Classics) (9781926444192); The Wizard of Oz (Paper Mill Press Classics) (9781774022818); Wuthering Heights (Paper Mill Press Classics) (9781926444253); Babylonia (9781443474917).
- **Cover is small, replace with a photo or scan**: All Day Is a Long Time (9780358572015); The Secret Garden (Paper Mill Press Classics) (9781774021767); The Call of the Wild (Paper Mill Press Classics) (9781926444185); The Jungle Book (Paper Mill Press Classics) (9781926444291).

## Settled on 2026-12-28

- Bad Men; Eat, Slay, Love; She Kills Me; Wandermelon; and We Will Be Jaguars are hardcovers. Of Orcas and Men is a paperback.
- Flesh: 9781982122799 is the hardcover and 9781982122805 is the paperback.
- You Like It Darker: 9781668037713 is the hardcover and 9781668037720 is the paperback with a bonus story.
- All the Other Mothers Hate Me (9798217067527) is the large print edition.

Titles sold in two bindings have one listing per ISBN: The River Is Waiting, The Women, The Irish
Goodbye, Hidden Pictures, The Soulmate, The Sirens, Our World: India, Our World: Brazil.

## Need a retail price (64)

| ISBN | Title | Author | Delivered |
|---|---|---|---|
| 9781335993953 | All Signs Point to Malibu | Jennifer Snow | 5 |
| 9780063237117 | American Negra: A Memoir | Natasha S. Alford | 5 |
| 9780063378421 | At Home in a Faraway Place | Lynne Rae Perkins | 5 |
| 9781443474917 | Babylonia | Costanza Casati | 5 |
| 9780316585835 | Beasts of the Sea | Iida Turpeinen (trans. David Hackston) | 4 |
| 9781605374765 | The Big Five | Bella Makatini, Judi Abbot | 5 |
| 9781101946909 | Brave Enough | Cheryl Strayed | 3 |
| 9781668033432 | The Breakaway | Jennifer Weiner | 4 |
| 9781926444185 | The Call of the Wild (Paper Mill Press Classics) | Jack London | 3 |
| 9781250031259 | Death at SeaWorld | David Kirby | 1 |
| 9781668003671 | Docile: Memoirs of a Not-So-Perfect Asian Girl | Hyeseung Song | 2 |
| 9780593900758 | Don't Lose Mr. Cuddles (Life Lessons From Chip the Dog) | Dev Petty, Mike Boldt | 1 |
| 9798217113217 | Dragonborn | Struan Murray | 2 |
| 9780062279286 | Flower Girls: A Story of Sisters | Jacqueline Preiss Weitzman, Robin Preiss Glasser | 3 |
| 9781400245598 | Food to Die For: Recipes and Stories From America's Most Legendary Haunted Places | Amy Bruni, Julie Tremaine | 5 |
| 9781481422987 | Freedom Summer | Deborah Wiles, Jerome Lagarrigue | 2 |
| 9780593733875 | From Here to the Great Unknown | Lisa Marie Presley, Riley Keough | 4 |
| 9781481495318 | From Tree to Sea | Shelley Moore Thomas | 5 |
| 9780156034678 | Grayson | Lynne Cox | 2 |
| 9781538776308 | The Heir Apparent | Rebecca Armitage | 5 |
| 9780316595247 | Honey in Her Veins | Ruth McKell | 4 |
| 9780063346574 | The Horse | Willy Vlautin | 5 |
| 9781499816075 | I Know the Whale | Robin Yardi | 2 |
| 9781250328113 | Just Some Stupid Love Story | Katelyn Doyle | 2 |
| 9781538773666 | Kids, Wait Till You Hear This! | Liza Minnelli | 2 |
| 9781982104498 | Let Us Descend | Jesmyn Ward | 4 |
| 9781250392817 | The Lions' Run | Sara Pennypacker | 2 |
| 9781536218688 | The Lodge That Beaver Built | Randi Sonenshine, Anne Hunter | 3 |
| 9781250075734 | Love Warrior: A Memoir | Glennon Doyle Melton | 5 |
| 9781643750972 | Lucky Turtle | Bill Roorbach | 1 |
| 9780063336964 | Mansion Beach | Meg Mitchell Moore | 5 |
| 9781668069608 | The Many Lives of Mama Love: A Memoir of Lying, Stealing, Writing, and Healing | Lara Love Hardin | 4 |
| 9781538774977 | Married to the Mafia | Lucy Smoke | 4 |
| 9780593597408 | Matriarch: A Memoir | Tina Knowles | 3 |
| 9781662512049 | Meatballs for Grandpa | Jeanette Fazzari Jones, Jaclyn Sinquett | 2 |
| 9780593653982 | Memorial Days: A Memoir | Geraldine Brooks | 3 |
| 9781668008997 | Miss Morgan's Book Brigade | Janet Skeslien Charles | 3 |
| 9780593856291 | Nellie's Big Splash | Cori Doerrfeld | 20 |
| 9780593372463 | One Turtle's Last Straw: The Real-Life Rescue That Sparked a Sea Change | Elisa Boxer | 3 |
| 9781665972888 | Our Frozen Planet | Leisa Stewart-Sharpe, Kim Smith | 5 |
| 9781665903349 | Out of Range | Heidi Lang | 2 |
| 9780840716880 | The Perfect Rom-Com | Melissa Ferguson | 5 |
| 9781668050415 | Pretty Boys Are Poisonous: Poems | Megan Fox | 5 |
| 9780063050860 | The Road to the Salt Sea | Samuel Oluwatosin Kolawole | 3 |
| 9781250825551 | Saturday Sancocho | Leyla Torres | 4 |
| 9781668023334 | Say Hello to My Little Friend | Jennine Capó Crucet | 3 |
| 9780062791283 | Sea Bear: A Journey for Survival | Lindsay Moore | 1 |
| 9781419773921 | Sea Change | Susan Fletcher | 2 |
| 9780593703267 | The Secret Elephant: Inspired By a True Story of Friendship | Ellan Rankin | 4 |
| 9781250832023 | Seed | Caryl Lewis | 3 |
| 9781668003183 | Sociopath: A Memoir | Patric Gagne | 5 |
| 9781982195311 | Soil: The Story of a Black Mother's Garden | Camille T. Dungy | 3 |
| 9781250305978 | Somebody's Daughter: A Memoir | Ashley C. Ford | 4 |
| 9781509889846 | Spaghetti Hunters | Morag Hood | 3 |
| 9781250759368 | Speak to Me of Home | Jeanine Cummins | 4 |
| 9780593569085 | Tate's Wild Rescue | Jenny Turnbull, Izzy Burton | 4 |
| 9780593448793 | There's Always This Year: On Basketball and Ascension | Hanif Abdurraqib | 3 |
| 9781250144638 | What Elephants and Whales Think and Feel (Beyond Words, Bk. 1) | Carl Safina | 1 |
| 9781496740700 | When the Jessamine Grows | Donna Everhart | 3 |
| 9781250093967 | A Whisper of Horses | Zillah Bethell | 2 |
| 9781668043431 | Willie and Annie Nelson's Cannabis Cookbook | Willie Nelson, Annie Nelson | 5 |
| 9781668033227 | The Witches of El Paso | Luis Jaramillo | 4 |
| 9780711278493 | The World at Night: Spectacular Photographs of the Night Sky | Babak Tafreshi | 2 |
| 9781668037713 | You Like It Darker: Stories | Stephen King | 5 |

## Never shipped (86)

| ISBN | Title | Author |
|---|---|---|
| 9781250873828 | Above the Salt | Katherine Vaz |
| 9781400246748 | Ace, Marvel, Spy: A Novel of Alice Marble | Jenni L. Walsh |
| 9780063381506 | Adam and Evie's Matchmaking Tour | Nora Nguyen |
| 9780064432771 | Africa Dream | Eloise Greenfield |
| 9780618127351 | Africa in My Blood: An Autobiography in Letters | Jane Goodall |
| 9780063049895 | Afterparties | Anthony Veasna So |
| 9780358572015 | All Day Is a Long Time | David Sanchez |
| 9781328915320 | All Grown Up | Jami Attenberg |
| 9781250803856 | All the Dangerous Things | Stacy Willingham |
| 9798217067527 | All the Other Mothers Hate Me (Large Print) | Sarah Harman |
| 9781250353528 | All the Water in the World | Eiren Caffall |
| 9780593729397 | The American Daughters | Maurice Carlos Ruffin |
| 9780593718926 | And Then There Was You | Sophie Cousens |
| 9781668218891 | Any Means Necessary | Lila Herron |
| 9781664300552 | As the World Goes By | Jonny Lambert |
| 9780760381243 | Best of the '90s Coloring Book | Walter Foster Creative Team, Wesley Jones |
| 9781538768464 | Big Dumb Eyes: Stories From a Simpler Mind | Nate Bargatze |
| 9780063322790 | Blessing of the Lost Girls (Large Print) | J. A. Jance |
| 9781982132125 | Blood in the Garden: The Flagrant History of the 1990s New York Knicks | Chris Herring |
| 9781400347476 | A Bookseller in Madrid | Mario Escobar |
| 9781250342751 | Bookshops & Bonedust | Travis Baldree |
| 9781503763678 | Bork | Rhys Kitson |
| 9781649379801 | Bright Lights and Summer Nights | Kat Singleton |
| 9781250364418 | The Business Trip | Jessie Garcia |
| 9780446615884 | Cane River | Lalita Tademy |
| 9781250344267 | The Coven | Harper L. Woods |
| 9781250852656 | The Crown in Crisis: Countdown to the Abdication | Alexander Larman |
| 9780593615744 | The Day Madear Voted | Wade Hudson |
| 9781499812251 | Dear Reader: A Love Letter to Libraries | Tiffany Rose |
| 9781668024843 | Death Valley | Melissa Broder |
| 9781639730377 | Deep as the Sky, Red as the Sea | Rita Chang-Eppig |
| 9781668065488 | Didion and Babitz | Lili Anolik |
| 9781803362571 | Doctor Strange: Dimension War | James Lovegrove |
| 9781538774960 | The Doctor's Wife | Daniel Hurst |
| 9780762471706 | E Is for Environment: The ABCs of Conservation | Lucy Curran, Francesca Rosa |
| 9781668219614 | A Far-Flung Life | M. L. Stedman |
| 9781668010075 | The Fate of the Generals: MacArthur | Jonathan Horn |
| 9781982122799 | Flesh | David Szalay |
| 9781250866448 | Friends, Lovers, and the Big Terrible Thing | Matthew Perry |
| 9781538774700 | Gone Before Goodbye | Reese Witherspoon, Harlan Coben |
| 9781645661900 | A Harvest of Hearts (Deluxe Stenciled Edges) | Andrea Eames |
| 9780593724224 | Husbands & Lovers | Beatriz Williams |
| 9781668034538 | I Fell in Love With Hope | Lancali |
| 9781547618057 | If We Never End (Deluxe Limited Edition) | Laura Taylor Namey |
| 9781250832917 | Jack | Marilynne Robinson |
| 9781839236990 | Jack and the Beanstalk (Fairy Tale Pop-Up Book) | Emma Kenttälä, Samara Hardy |
| 9781926444291 | The Jungle Book (Paper Mill Press Classics) | Rudyard Kipling |
| 9780063377684 | Lake Effect | Cynthia D'Aprix Sweeney |
| 9781250372031 | Last Night in Brooklyn | Xochitl Gonzalez |
| 9781250340108 | Lenny Marks Gets Away With Murder | Kerryn Mayne |
| 9781951836849 | The Lion Queen | Rina Singh |
| 9781250754776 | A Most Beautiful Thing: The True Story of America's First All-Black High School Rowing Team | Arshay Cooper |
| 9781443470209 | A Murder in Paris | Matthew Blake |
| 9780062967268 | Mussolini's Daughter: The Most Dangerous Woman in Europe | Caroline Moorehead |
| 9781529094794 | My Heart Was a Tree: Poems and Thoughts | Michael Morpurgo, Yuval Zommer |
| 9781507222836 | The Official Yellowstone Bar Book | Lex Taylor, Nathan Gurr |
| 9781250333889 | Our Infinite Fates (Deluxe Limited Edition) | Laura Steven |
| 9781250897954 | Park Avenue | Renée Ahdieh |
| 9780803700970 | The Patchwork Quilt | Valerie Flournoy |
| 9780593715673 | Pets and the City: True Tales of a Manhattan House Call Veterinarian | Amy Attas |
| 9781926444239 | Pride and Prejudice (Paper Mill Press Classics) | Jane Austen |
| 9780374535032 | Radiance of Tomorrow | Ishmael Beah |
| 9781250275721 | The Rise: Kobe Bryant and the Pursuit of Immortality | Mike Sielski |
| 9781797211756 | A River of Dust: The Life-Giving Link Between North Africa and the Amazon | Jilanne Hoffmann, Eugenia Mello |
| 9781454921523 | Rocket Shoes | Sharon Skinner, Ward Jenkins |
| 9781538759196 | Say You'll Remember Me (Bk. 1) | Abby Jimenez |
| 9781774021767 | The Secret Garden (Paper Mill Press Classics) | Frances Hodgson Burnett |
| 9781804181782 | Secrets of Malta | Cecily Blench |
| 9781926444192 | Sense and Sensibility (Paper Mill Press Classics) | Jane Austen |
| 9780593646946 | Shark at Sister Tea | Barbara Joosse |
| 9781626721340 | Shawn Loves Sharks | Curtis Manley |
| 9781250409256 | The Sleepless (Bk. 1) | Jen Williams |
| 9781250335005 | Starcana: Moon Magic: A Coloring Book | Ash Miyagawa |
| 9780593724002 | The Summer We Started Over | Nancy Thayer |
| 9780593319376 | Tales of Al: The Water Rescue Dog | Lynne Cox |
| 9781789095678 | Tales of Wakanda (Black Panther) | Nikki Giovanni, Tananarive Due, Cadwell Turnbull, Jesse J. Holland |
| 9781472860255 | Turning The Tide: The USAAF in North Africa and Sicily | Thomas McKelvey Cleaver |
| 9781538742129 | The Untelling | Tayari Jones |
| 9780063088344 | Valiant Women: The Extraordinary American Servicewomen Who Helped Win World War II | Lena S. Andrews |
| 9781665918275 | Where the Deer Slip Through | Katey Howes |
| 9781774022818 | The Wizard of Oz (Paper Mill Press Classics) | L. Frank Baum |
| 9781668009048 | The Woman in Me | Britney Spears |
| 9781926444253 | Wuthering Heights (Paper Mill Press Classics) | Emily Brontë |
| 9780063417250 | You Belong With Me | Mhairi McFarlane |
| 9781668037720 | You Like It Darker: Stories | Stephen King |
| 9780316594929 | You With the Sad Eyes: A Memoir | Christina Applegate |

## On the way (16)

| ISBN | Title | Author |
|---|---|---|
| 9781400342600 | Bees in June | Elizabeth Bass Parman |
| 9781400344741 | The Book Club for Troublesome Women | Marie Bostwick |
| 9781400347308 | Counting Backwards | Jacqueline Friedland |
| 9781400245765 | Everything Is Probably Fine | Julia London |
| 9781400337019 | Ghosts of Honolulu | Mark Harmon, Leon Carroll Jr. |
| 9781400248605 | Ghosts of Panama | Mark Harmon, Leon Carroll Jr. |
| 9781400252985 | Ghosts of Sicily | Mark Harmon, Leon Carroll Jr. |
| 9780840716941 | It's All Relative | Rachel Magee |
| 9781400237258 | The Memory of Lavender and Sage | Aimie K. Runyan |
| 9781401688486 | The River | Michael Neale |
| 9781400347971 | The Shark House | Sara Ackerman |
| 9781400351305 | The Star Society | Gabriella Saab |
| 9780840713698 | The Summer of Yes | Courtney Walsh |
| 9780840716972 | What Not to Do on Vacation | Rachel Magee |
| 9780785253044 | When We Had Wings | Ariel Lawhon, Kristina McMorris, Susan Meissner |
| 9780840716910 | Without a Clue | Melissa Ferguson |

## How to add more books later

```bash
node tools/lookup-isbn.mjs 9780000000000 9780000000001
```

Prints real metadata + downloads any available cover into `tools/originals/catalog/`. If that
comes back "NOT FOUND", try `node tools/search-title.mjs "<isbn>|<title>"` for a title-based
fallback. If Open Library has nothing, Bookshop.org serves real distributor cover scans directly by
ISBN — `https://images-us.bookshop.org/ingram/{isbn}.jpg?v=enc-v1&width=1000` — worth trying before
concluding a cover is unavailable; always open and visually confirm it against the title/author
before using it. Then build 350, 525 and 700px WebP files into
`public/images/catalog/` for the new cover only (`tools/prep-images.mjs` rebuilds every image,
including the hand-finished tee photos), and add
the entry to `lib/catalog.ts` by hand (`status: "review"` until price/stock are confirmed, then
`"published"` with a real `formats` array).
