/**
 * Sewing pattern studio — the wording of the "sew from scratch" guide: reusable step snippets (EN + KA), notions and
 * the step order of every garment. Pure data; guide.ts assembles it into a SewingGuide.
 * Exports: Bi, STEP, STEP_ORDER, NOTIONS.
 */
import type { GarmentType } from './types';

export interface Bi {
  en: string;
  ka: string;
}
const b = (en: string, ka: string): Bi => ({ en, ka });

export const STEP: Record<string, Bi> = {
  prep: b(
    'Wash, dry and press the fabric first (it must shrink before cutting). Fold it right sides together along the grain, pin the pattern pieces with the grainline arrows parallel to the selvedge, and cut each piece the number of times printed on it. Cut the notches as 3 mm snips.',
    'ქსოვილი ჯერ გარეცხეთ, გააშრეთ და გააუთოეთ — გამოჭრამდე უნდა დაჯდეს. ძაფის მიმართულებით გადაკეცეთ პირისპირ (სწორი მხარეებით ერთმანეთისკენ), თარგის ნაწილები ქინძისთავებით დაამაგრეთ ისე, რომ ძაფის მიმართულების ისრები ქსოვილის ნაპირის პარალელური იყოს, და თითოეული ნაწილი გამოჭერით იმდენჯერ, რამდენიც მასზეა მითითებული. ნაჭდევები გადაიტანეთ 3 მმ-იანი პატარა ჭრილებით.'
  ),
  interfacing: b(
    'Fuse the interfacing to the wrong side of the pieces marked "interfacing" (press, do not slide the iron) and let them cool before moving.',
    'ფლიზელინი დააწებეთ „ფლიზელინით“ მონიშნული ნაწილების უკუღმა მხარეს: უთო დააჭირეთ და აწიეთ, ნუ გაასრიალებთ. ნაწილები ადგილიდან მხოლოდ გაცივების შემდეგ დაძარით.'
  ),
  shoulders: b(
    'Place the front and back right sides together and sew the shoulder seams with the printed seam allowance. Press the seams towards the back.',
    'წინა და უკანა ნაწილები დაადეთ პირისპირ (სწორი მხარეებით ერთმანეთისკენ) და მხრის ნაკერები გაკერეთ თარგზე მითითებული ნაკერის მარაგით. ნაკერის მარაგი გააუთოეთ უკანა ნაწილისკენ.'
  ),
  neckband: b(
    'Fold the rib neck binding in half lengthways and join its short ends into a ring. Divide the ring and the neckline into four equal parts, pin them together and sew with a stretch stitch, stretching the band slightly. Press the seam towards the garment.',
    'რიბანის ყელის ზოლი სიგრძეზე შუაზე გადაკეცეთ და მოკლე ბოლოები რგოლად შეაერთეთ. რგოლი და ყელის ამონაჭერი ოთხ თანაბარ ნაწილად დაყავით, ნიშნულები ერთმანეთს დაამთხვიეთ, დაამაგრეთ და გაკერეთ ელასტიური ნაკერით — კერვისას ზოლი ოდნავ გაჭიმეთ, რომ ყელის ამონაჭერს თანაბრად მოერგოს. ნაკერის მარაგი გააუთოეთ ნაკეთობისკენ.'
  ),
  binding: b(
    'Finish the neckline and armholes with the bias binding: sew it to the right side, fold it over the raw edge to the inside, press and topstitch close to the fold.',
    'ყელისა და მკლავის ამონაჭრები დაამუშავეთ ირიბი ბეიკით: მიაკერეთ სწორ მხარეს, ნაჭრის კიდეზე გადაკეცეთ შიგნით, გააუთოეთ და ნაკეცთან ახლოს ზედა ნაკერით გაკერეთ.'
  ),
  sleeves: b(
    'Match the sleeve centre notch with the shoulder seam and the side notches with the underarm notches. Pin and sew each sleeve into its armhole while the garment is still flat (before the side seams). Press the seam towards the sleeve.',
    'სახელოს თავის შუა ნაჭდევი დაამთხვიეთ მხრის ნაკერს, გვერდითი ნაჭდევები კი — იღლიის ნაჭდევებს. სახელო დაამაგრეთ და მიაკერეთ მკლავის ამონაჭერს, სანამ ნაკეთობა ჯერ კიდევ გაშლილია (გვერდითი ნაკერების გაკერვამდე). ნაკერის მარაგი გააუთოეთ სახელოსკენ.'
  ),
  sides: b(
    'With right sides together, sew each side seam in one pass from the sleeve hem (or armhole) down to the garment hem, matching the underarm seams. Finish the raw edges and press the seams towards the back.',
    'ნაკეთობა დაკეცეთ პირისპირ და თითოეული გვერდითი ნაკერი ერთი სვლით გაკერეთ — სახელოს ბოლოდან (ან მკლავის ამონაჭრიდან) ნაკეთობის ბოლომდე; იღლიის ნაკერები ზუსტად დაამთხვიეთ. ნაკერის მარაგი გადაამუშავეთ ოვერლოკით ან ზიგზაგით და გააუთოეთ უკანა ნაწილისკენ.'
  ),
  sidesNoSleeve: b(
    'With right sides together, sew the side seams from the armhole down to the hem. Finish the raw edges and press the seams towards the back.',
    'გვერდითი ნაკერები გაკერეთ პირისპირ, მკლავის ამონაჭრიდან ბოლომდე. ნაკერის მარაგი გადაამუშავეთ და გააუთოეთ უკანა ნაწილისკენ.'
  ),
  cuffs: b(
    'Fold each rib cuff in half, join the short ends into a ring, and sew it to the sleeve hem matching the quarter marks; stretch the cuff slightly while sewing.',
    'რიბანის თითო მანჟეტი შუაზე გადაკეცეთ, მოკლე ბოლოები რგოლად შეაერთეთ და მიაკერეთ სახელოს ბოლოს, მეოთხედის ნიშნულები დაამთხვიეთ; კერვისას მანჟეტი ოდნავ გაჭიმეთ, რომ სახელოს სიგანეს თანაბრად მოერგოს.'
  ),
  hemBand: b(
    'Join the short ends of the rib hem band into a ring and sew it to the lower edge, matching the quarter marks and stretching it slightly.',
    'რიბანის ბოლოს ზოლის მოკლე ბოლოები რგოლად შეაერთეთ და ზოლი მიაკერეთ ნაკეთობის ქვედა კიდეს — მეოთხედის ნიშნულები დაამთხვიეთ და კერვისას ზოლი ოდნავ გაჭიმეთ.'
  ),
  hem: b(
    'Fold the hem up by the printed hem allowance (turn the raw edge under once, press, then fold again), pin and topstitch. Use a twin needle or zig-zag on knit fabric. Press.',
    'ბოლო ააკეცეთ თარგზე მითითებული ბოლოს მარაგით: ნაჭრის კიდე ჯერ ერთხელ შეკეცეთ შიგნით და გააუთოეთ, შემდეგ კიდევ ერთხელ გადაკეცეთ, დაამაგრეთ და ზედა ნაკერით გაკერეთ. ტრიკოტაჟზე გამოიყენეთ ორმაგი ნემსი ან ზიგზაგი. ბოლოს გააუთოეთ.'
  ),
  patchPocket: b(
    'Fold the pocket top over twice and stitch it. Press the other three edges under by the seam allowance, place the pocket on the garment at the position you like (check on the body), pin and topstitch along the sides and bottom, reinforcing the top corners.',
    'ჯიბის ზედა კიდე ორჯერ გადაკეცეთ და გაკერეთ. დანარჩენი სამი კიდე ნაკერის მარაგის სიგანეზე შეკეცეთ შიგნით და გააუთოეთ. ჯიბე სასურველ ადგილას დაადეთ ნაკეთობას (სხეულზე მოსინჯეთ), დაამაგრეთ და გვერდებსა და ქვედა კიდეზე ზედა ნაკერით გაკერეთ; ზედა კუთხეები უკუსვლით გაამაგრეთ.'
  ),
  weltPocket: b(
    'Prepare the pocket: sew the pocket piece to the front at the marked place, cut the opening, turn the welt/pocket bag inside, press and topstitch the opening; close the pocket bag edges.',
    'ჯიბე მოამზადეთ: ჯიბის ნაწილი მიაკერეთ წინა ნაწილს მონიშნულ ადგილას, გაჭერით ჯიბის ჭრილი, ჯიბის ზოლი და ტომარა შიგნით გადააბრუნეთ, გააუთოეთ და ჭრილს ირგვლივ ზედა ნაკერით გაკერეთ; ბოლოს ჯიბის ტომრის კიდეები შეკერეთ.'
  ),
  kangaroo: b(
    'Press the pocket top and bottom hems, sew them, then pin the pocket to the front and topstitch both slanted sides; leave the top and bottom open for the hands.',
    'კენგურუს ჯიბის ზედა და ქვედა კიდეები გადაკეცეთ, გააუთოეთ და გაკერეთ. შემდეგ ჯიბე დაამაგრეთ წინა ნაწილზე და ორივე დახრილი გვერდი ზედა ნაკერით გაკერეთ; ზედა და ქვედა მხარე ხელებისთვის ღია დატოვეთ.'
  ),
  hood: b(
    'Sew the two hood sides together along the curved back edge. Hem the front face opening, then pin the hood to the neckline (centre back to the back neck, hood front to the front edges) and sew.',
    'კაპიუშონის ორი ნაწილი პირისპირ დაადეთ და მომრგვალებულ უკანა კიდეზე გაკერეთ. სახის ამონაჭრის კიდე დაამუშავეთ, შემდეგ კაპიუშონი დაამაგრეთ ყელის ამონაჭერზე (კაპიუშონის უკანა ნაკერი — ზურგის შუა ხაზს, წინა კიდეები — ნაკეთობის წინა კიდეებს) და მიაკერეთ.'
  ),
  zip: b(
    'Insert the zip: place it face down on the right side of one front edge, sew it, repeat on the other side, turn, press and topstitch both sides so the teeth meet at the centre front. Check it opens smoothly before cutting the tape.',
    'ელვაშესაკრავი ჩაკერეთ: დაადეთ პირქვე ერთი წინა კიდის სწორ მხარეს და მიაკერეთ, იგივე გაიმეორეთ მეორე მხარეს. გადააბრუნეთ, გააუთოეთ და ორივე მხარე ზედა ნაკერით გაკერეთ ისე, რომ კბილები წინა შუა ხაზზე შეხვდეს ერთმანეთს. ლენტის მოჭრამდე შეამოწმეთ, თავისუფლად იკვრება თუ არა.'
  ),
  buttons: b(
    'Mark and sew the buttonholes on the right front (the left front for a women\'s garment) spaced evenly, then sew the buttons to match. Press the finished placket.',
    'მარჯვენა წინა ნაწილზე (ქალის ნაკეთობაზე — მარცხენაზე) თანაბარი დაშორებით მონიშნეთ და გააკეთეთ საღილეები, შემდეგ მათ შესაბამისად მიაკერეთ ღილები. მზა საკინძე გააუთოეთ.'
  ),
  facing: b(
    'Sew the interfaced front facings to the front edges and neckline, trim and clip the curves, turn them to the inside, press and understitch or topstitch.',
    'ფლიზელინით გამაგრებული წინა ამოსაკერები მიაკერეთ წინა კიდეებსა და ყელის ამონაჭერს, ნაკერის მარაგი შეამოკლეთ და მრუდებზე ნაჭდევები გაუკეთეთ. ამოსაკერები შიგნით გადააბრუნეთ, გააუთოეთ და კიდესთან ზედა ნაკერით გაკერეთ.'
  ),
  collarJacket: b(
    'Sew the two collar pieces right sides together along the outer edge, turn, press, then attach the collar to the neckline between the notches and finish the seam.',
    'საყელოს ორი ნაწილი პირისპირ დაადეთ და გარე კიდეზე გაკერეთ, გადააბრუნეთ და გააუთოეთ. შემდეგ საყელო ნაჭდევებს შორის მიაკერეთ ყელის ამონაჭერს და ნაკერი დაამუშავეთ.'
  ),
  collarShirt: b(
    'Make the collar and the collar stand (interfaced): sew the collar pieces, turn and press, sandwich the collar between the two stand pieces, sew along the top, then attach the stand to the neckline and topstitch.',
    'მოამზადეთ საყელო და საყელოს დგარი (ფლიზელინით): საყელოს ნაწილები შეკერეთ, გადააბრუნეთ და გააუთოეთ, საყელო მოათავსეთ დგარის ორ ნაწილს შორის და ზედა კიდეზე გაკერეთ. ბოლოს დგარი მიაკერეთ ყელის ამონაჭერს და ზედა ნაკერით გაკერეთ.'
  ),
  shirtCuffs: b(
    'Interface the cuffs, sew them closed at the ends, attach them to the sleeve hems (gather or pleat the sleeve to fit) and topstitch all around.',
    'მანჟეტები ფლიზელინით გაამაგრეთ, ბოლოები შეკერეთ, მიაკერეთ სახელოს ბოლოებს (საჭიროებისამებრ სახელო ოდნავ შეკრიფეთ ან ნაკეცებად ჩაკეცეთ) და ირგვლივ ზედა ნაკერით გაკერეთ.'
  ),
  crotch: b(
    'Sew the front pieces together along the centre front curve, and the back pieces along the centre back curve. Then match the two crotch seams, pin the inseams from hem to hem and sew them in one pass.',
    'წინა ტოტები პირისპირ დაადეთ და წინა შუა ნაკერის მრუდზე გაკერეთ, უკანა ტოტები — უკანა შუა ნაკერის მრუდზე. შემდეგ ორი შუა ნაკერი ერთმანეთს დაამთხვიეთ, ტოტების შიდა ნაკერები ერთი ბოლოდან მეორემდე დაამაგრეთ და ერთი სვლით გაკერეთ.'
  ),
  trouserSides: b(
    'Pin the front and back legs right sides together and sew the outer side seams from waist to hem. Finish the seam allowances and press them towards the back.',
    'წინა და უკანა ტოტები დაამაგრეთ პირისპირ და გარე გვერდითი ნაკერები გაკერეთ წელიდან ბოლომდე. ნაკერის მარაგი გადაამუშავეთ და გააუთოეთ უკანა ნაწილისკენ.'
  ),
  pocketBags: b(
    'Sew the pocket bags to the side-seam openings of the front legs, turn them inside, topstitch the opening edge and baste the pockets to the waist before the waistband.',
    'ჯიბის ტომრები მიაკერეთ წინა ტოტების გვერდითი ნაკერის ჯიბის ღიობებს, შიგნით გადააბრუნეთ, ღიობის კიდე ზედა ნაკერით გაკერეთ და ჯიბეები ქამრის მიკერებამდე წელის კიდესთან წინასწარ მოკოხეთ.'
  ),
  waistbandElastic: b(
    'Fold the waistband in half lengthways and sew it to the waist edge, leaving a 4 cm gap at the back. Thread the elastic through, overlap and sew its ends, then close the gap and topstitch the waistband.',
    'წელის ქამარი სიგრძეზე შუაზე გადაკეცეთ და მიაკერეთ წელის კიდეს, უკანა მხარეს 4 სმ ღიობი დატოვეთ. რეზინი გაატარეთ ქამარში, ბოლოები ერთმანეთზე გადაადეთ და შეკერეთ, შემდეგ ღიობი დახურეთ და ქამარი ზედა ნაკერით გაკერეთ.'
  ),
  waistCasing: b(
    'Fold the waist edge over by the casing allowance, sew it down leaving a 4 cm gap, thread the elastic through, overlap and sew the ends, then close the gap.',
    'წელის კიდე ტუნელის მარაგის სიგანეზე გადაკეცეთ და გაკერეთ, 4 სმ ღიობი დატოვეთ. რეზინი გაატარეთ ტუნელში, ბოლოები ერთმანეთზე გადაადეთ და შეკერეთ, შემდეგ ღიობი დახურეთ.'
  ),
  skirtSides: b(
    'With right sides together sew the two side seams, finish the edges and press the seams towards the back.',
    'ორი გვერდითი ნაკერი გაკერეთ პირისპირ (სწორი მხარეებით ერთმანეთისკენ), ნაკერის მარაგი გადაამუშავეთ და გააუთოეთ უკანა ნაწილისკენ.'
  ),
  apronHems: b(
    'Press and sew a narrow double hem along all the outer edges of the apron body (sides, neckline curves and bottom).',
    'წინსაფრის ძირითადი ნაწილის ყველა გარე კიდეზე (გვერდები, ყელის მრუდები და ბოლო) ვიწრო ორმაგი ჩაკეცვა გააუთოეთ და გაკერეთ.'
  ),
  apronStraps: b(
    'Fold the neck strap and the two waist ties in half lengthways, sew the long edge and one short end, turn and press. Sew the neck strap to the top corners of the bib and the ties to the waist sides, reinforcing with a small square of stitching.',
    'კისრის თასმა და წელის ორი თასმა სიგრძეზე შუაზე გადაკეცეთ, გაკერეთ გრძელი კიდე და ერთი მოკლე ბოლო, გადააბრუნეთ და გააუთოეთ. კისრის თასმა მიაკერეთ გულისპირის ზედა კუთხეებს, წელის თასმები — წელის გვერდებს და თითოეული გაამაგრეთ პატარა კვადრატული ნაკერით.'
  ),
  hatCrown: b(
    'Sew the side band into a ring, then pin the crown circle to the ring (use the four notches to space it evenly) and sew. Do the same for the lining.',
    'გვერდითი ზოლი რგოლად შეკერეთ, შემდეგ ქუდის თავის წრე დაამაგრეთ რგოლზე (ოთხი ნაჭდევით თანაბრად გაანაწილეთ) და მიაკერეთ. იგივე გაიმეორეთ სარჩულზე.'
  ),
  hatBrim: b(
    'Join the two brim halves into a ring (two layers for a firm brim), turn and topstitch the outer edge in rows 8 mm apart. Attach the brim to the crown, then attach the lining and turn the hat through the gap left in the lining; close the gap.',
    'ფარფლის ორი ნახევარი რგოლად შეაერთეთ (მყარი ფარფლისთვის — ორ ფენად), გადააბრუნეთ და გარე კიდე 8 მმ დაშორებით რამდენიმე რიგად ზედა ნაკერით გაკერეთ. ფარფლი მიაკერეთ ქუდის თავს, შემდეგ მიაკერეთ სარჩული და ქუდი სარჩულში დატოვებული ღიობიდან გადააბრუნეთ; ღიობი დახურეთ.'
  ),
  scarfSew: b(
    'Place the two scarf panels right sides together and sew around the edge leaving a 15 cm gap on one short end. Clip the corners, turn right side out through the gap, press and close the gap with a ladder stitch or topstitch all round.',
    'შარფის ორი ნაწილი პირისპირ დაადეთ და ირგვლივ გაკერეთ, ერთ მოკლე მხარეზე 15 სმ ღიობი დატოვეთ. კუთხეებზე ნაკერის მარაგი დიაგონალზე შეამოკლეთ, ღიობიდან სწორ მხარეზე გადმოაბრუნეთ, გააუთოეთ და ღიობი ფარული ნაკერით დახურეთ ან ირგვლივ ზედა ნაკერით გაკერეთ.'
  ),
  toteBag: b(
    'Sew the inner pocket onto one panel. Fold and sew the straps, pin them to the right side of the panels at the marked positions. Sew the two panels right sides together along the sides and bottom, box the corners if you like, hem the top and turn right side out.',
    'შიდა ჯიბე მიაკერეთ ერთ ნაწილს. სახელურები გადაკეცეთ, გაკერეთ და ნაწილების სწორ მხარეს მონიშნულ ადგილებში დაამაგრეთ. ორი ნაწილი პირისპირ დაადეთ და გვერდებსა და ძირზე გაკერეთ, სურვილისამებრ კუთხეები მოცულობისთვის „ყუთისებრად“ შეკერეთ, ზედა კიდე ჩაკეცეთ და გაკერეთ, ბოლოს ჩანთა სწორ მხარეზე გადმოაბრუნეთ.'
  ),
  sidePanels: b(
    'Optional colour-block: sew each side panel between the front and back leg along the outer side seam (front leg, panel, back leg), right sides together, then press the seams towards the panel and topstitch them. Skip this step if you leave the panels out and sew the legs together directly.',
    'სურვილისამებრ ფერადი ჩანართი: თითო გვერდითი ზოლი ჩაკერეთ წინა და უკანა ტოტს შორის, გარე გვერდითი ნაკერის ხაზზე (წინა ტოტი, ზოლი, უკანა ტოტი), პირისპირ. ნაკერის მარაგი გააუთოეთ ზოლისკენ და ზედა ნაკერით გაკერეთ. თუ ზოლებს არ იყენებთ, ეს ნაბიჯი გამოტოვეთ და ტოტები პირდაპირ შეკერეთ.',
  ),
  waistDrawstring: b(
    'Make two small buttonholes (or vertical slots) on the front of the waistband, centred 2 cm apart. Fold the waistband in half lengthways, sew it to the waist edge leaving a 4 cm gap at the back, thread the elastic through, close the gap, then pull the drawstring through the front openings and knot both ends.',
    'ქამრის წინა მხარეს, შუაში, ერთმანეთისგან 2 სმ-ზე გააკეთეთ ორი პატარა საღილე (ან ვერტიკალური ჭრილი). ქამარი სიგრძეზე შუაზე გადაკეცეთ და მიაკერეთ წელის კიდეს, უკანა მხარეს 4 სმ ღიობი დატოვეთ. რეზინი გაატარეთ ქამარში, ღიობი დახურეთ, შემდეგ ბაწარი გამოატარეთ წინა ნახვრეტებში და ორივე ბოლოზე კვანძი გაუკეთეთ.',
  ),
  ankleCuffs: b(
    'Fold each rib ankle cuff in half, join the short ends into a ring and sew it to the leg hem, matching the quarter marks and stretching the cuff slightly. Press the seam towards the leg and topstitch if you like.',
    'რიბანის თითო კოჭის მანჟეტი შუაზე გადაკეცეთ, მოკლე ბოლოები რგოლად შეაერთეთ და მიაკერეთ ტოტის ბოლოს — მეოთხედის ნიშნულები დაამთხვიეთ და კერვისას მანჟეტი ოდნავ გაჭიმეთ. ნაკერის მარაგი გააუთოეთ ტოტისკენ და, სურვილისამებრ, ზედა ნაკერით გაკერეთ.',
  ),
  press: b(
    'Final press: trim loose threads, press every seam once more, check the fit on a body or a toile, and the garment is finished.',
    'საბოლოო გაუთოება: ზედმეტი ძაფები მოჭერით, ყველა ნაკერი კიდევ ერთხელ გააუთოეთ, მორგება შეამოწმეთ სხეულზე ან საცდელ მოდელზე — და ნაკეთობა მზადაა.'
  ),
};

const P = 'prep';
const END = 'press';

export const STEP_ORDER: Record<GarmentType, string[]> = {
  tshirt: [P, 'shoulders', 'neckband', 'sleeves', 'sides', 'hem', END],
  dress: [P, 'shoulders', 'binding', 'sidesNoSleeve', 'hem', END],
  skirt: [P, 'skirtSides', 'waistCasing', 'hem', END],
  hoodie: [P, 'shoulders', 'hood', 'sleeves', 'sides', 'kangaroo', 'cuffs', 'hemBand', 'zip', END],
  vest: [P, 'interfacing', 'weltPocket', 'shoulders', 'facing', 'binding', 'sidesNoSleeve', 'hem', 'buttons', END],
  trousers: [P, 'pocketBags', 'crotch', 'trouserSides', 'waistbandElastic', 'hem', END],
  shorts: [P, 'pocketBags', 'crotch', 'trouserSides', 'waistbandElastic', 'hem', END],
  apron: [P, 'apronHems', 'patchPocket', 'apronStraps', END],
  jacket: [P, 'interfacing', 'weltPocket', 'shoulders', 'collarJacket', 'sleeves', 'sides', 'cuffs', 'hemBand', 'zip', END],
  shirt: [P, 'interfacing', 'patchPocket', 'shoulders', 'collarShirt', 'sleeves', 'sides', 'shirtCuffs', 'hem', 'buttons', END],
  hat: [P, 'hatCrown', 'hatBrim', END],
  scarf: [P, 'scarfSew', END],
  tote: [P, 'toteBag', END],
  sweatshirt: [P, 'shoulders', 'neckband', 'sleeves', 'sides', 'cuffs', 'hemBand', END],
  joggers: [P, 'pocketBags', 'sidePanels', 'crotch', 'trouserSides', 'waistDrawstring', 'ankleCuffs', END],
  tracksuit: [P, 'shoulders', 'neckband', 'sleeves', 'sides', 'cuffs', 'hemBand', 'pocketBags', 'sidePanels', 'crotch', 'trouserSides', 'waistDrawstring', 'ankleCuffs', END],
};

export const NOTIONS: Record<GarmentType, Bi[]> = {
  tshirt: [b('Matching thread', 'შესაბამისი ძაფი'), b('Ballpoint / jersey needle 80/12', 'ბურთულიანი / ტრიკოტაჟის ნემსი 80/12'), b('Twin needle or zig-zag for the hem', 'ორმაგი ნემსი ან ზიგზაგი ბოლოსთვის'), b('Pins or clips, fabric scissors or rotary cutter', 'ქინძისთავები ან სამაგრები, ქსოვილის მაკრატელი ან როლიკური დანა')],
  dress: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 80/12', 'უნივერსალური ნემსი 80/12'), b('Hidden zip 35–50 cm (optional)', 'ფარული ელვა 35–50 სმ (სურვილისამებრ)'), b('Bias binding or self-fabric bias', 'ირიბი ბეიკა ან იმავე ქსოვილის ირიბი ზოლი')],
  skirt: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 80/12', 'უნივერსალური ნემსი 80/12'), b('Elastic 25 mm, waist measurement minus 10%', 'რეზინი 25 მმ, სიგრძით წელის გარშემოწერილობას გამოკლებული 10%'), b('Safety pin to thread the elastic', 'ინგლისური ქინძისთავი რეზინის გასატარებლად')],
  hoodie: [b('Matching thread', 'შესაბამისი ძაფი'), b('Ballpoint needle 90/14', 'ბურთულიანი ნემსი 90/14'), b('Open-end zip, garment length', 'ბოლომდე გასახსნელი ელვაშესაკრავი, ნაკეთობის სიგრძის'), b('Rib knit for cuffs and hem band', 'რიბანა მანჟეტებისა და ბოლოს ზოლისთვის'), b('Optional drawcord and eyelets for the hood', 'სურვილისამებრ შნური და ლუვერსები კაპიუშონისთვის')],
  vest: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 90/14', 'უნივერსალური ნემსი 90/14'), b('Fusible interfacing (light)', 'ფლიზელინი (მსუბუქი)'), b('5–6 buttons or a zip', '5–6 ღილი ან ელვა'), b('Bias binding for armholes', 'ირიბი ბეიკა მკლავის ამონაჭრებისთვის')],
  trousers: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal or denim needle 90/14', 'უნივერსალური ან ჯინსის ნემსი 90/14'), b('Elastic 30–40 mm or zip + button', 'რეზინი 30–40 მმ ან ელვა + ღილი'), b('Fusible interfacing for the waistband', 'ფლიზელინი წელის ქამრისთვის')],
  shorts: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 80/12', 'უნივერსალური ნემსი 80/12'), b('Elastic 30–40 mm for the waist', 'რეზინი 30–40 მმ წელზე'), b('Safety pin', 'ინგლისური ქინძისთავი')],
  apron: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 90/14', 'უნივერსალური ნემსი 90/14'), b('Optional D-rings for an adjustable neck strap', 'სურვილისამებრ D-რგოლები რეგულირებადი კისრის თასმისთვის')],
  jacket: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 90/14', 'უნივერსალური ნემსი 90/14'), b('Open-end zip, garment length', 'ბოლომდე გასახსნელი ელვაშესაკრავი, ნაკეთობის სიგრძის'), b('Rib knit for cuffs and hem band', 'რიბანა მანჟეტებისა და ბოლოს ზოლისთვის'), b('Fusible interfacing for the collar', 'ფლიზელინი საყელოსთვის')],
  shirt: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 80/12', 'უნივერსალური ნემსი 80/12'), b('Fusible interfacing (collar, stand, cuffs, placket)', 'ფლიზელინი (საყელო, დგარი, მანჟეტები, საკინძე)'), b('8–10 buttons (11 mm)', '8–10 ღილი (11 მმ)')],
  hat: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 90/14', 'უნივერსალური ნემსი 90/14'), b('Light fusible interfacing for the brim (optional)', 'მსუბუქი ფლიზელინი ფარფლისთვის (სურვილისამებრ)')],
  scarf: [b('Matching thread', 'შესაბამისი ძაფი'), b('Ballpoint needle 90/14 for knits', 'ბურთულიანი ნემსი 90/14 ტრიკოტაჟისთვის')],
  sweatshirt: [b('Matching thread', 'შესაბამისი ძაფი'), b('Ballpoint needle 90/14', 'ბურთულიანი ნემსი 90/14'), b('Rib knit with 5% elastane for neckband, cuffs and hem band', 'რიბანა 5% ელასტანით ყელის ზოლის, მანჟეტებისა და ბოლოს ზოლისთვის')],
  joggers: [b('Matching thread', 'შესაბამისი ძაფი'), b('Ballpoint needle 90/14', 'ბურთულიანი ნემსი 90/14'), b('Elastic 30–40 mm for the waist', 'რეზინი 30–40 მმ წელზე'), b('Drawstring cord 5–6 mm (or a fabric tie) and 2 eyelets or buttonholes', 'ბაწარი 5–6 მმ (ან ქსოვილის თასმა) და 2 ლუვერსი ან საღილე'), b('Rib knit with 5% elastane for the ankle cuffs', 'რიბანა 5% ელასტანით კოჭის მანჟეტებისთვის')],
  tracksuit: [b('Matching thread', 'შესაბამისი ძაფი'), b('Ballpoint needle 90/14', 'ბურთულიანი ნემსი 90/14'), b('Rib knit with 5% elastane for neckband, cuffs, hem band and ankle cuffs', 'რიბანა 5% ელასტანით ყელის ზოლის, მანჟეტების, ბოლოს ზოლისა და კოჭის მანჟეტებისთვის'), b('Elastic 30–40 mm for the waist', 'რეზინი 30–40 მმ წელზე'), b('Drawstring cord 5–6 mm (or a fabric tie) and 2 eyelets or buttonholes', 'ბაწარი 5–6 მმ (ან ქსოვილის თასმა) და 2 ლუვერსი ან საღილე')],
  tote: [b('Strong thread', 'მტკიცე ძაფი'), b('Heavy-duty needle 90/14', 'მკვრივი ქსოვილის ნემსი 90/14'), b('Optional interfacing for the straps and a magnetic snap', 'სურვილისამებრ ფლიზელინი სახელურებისთვის და მაგნიტური სამაგრი')],
};
