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
    'ქსოვილი ჯერ გარეცხეთ, გააშრეთ და გააუთოვეთ (ჭრამდე უნდა დაჯდეს). გადაკეცეთ ზედაპირებით შიგნით ძაფის მიმართულებით, დაამაგრეთ თარგის ნაწილები ისე, რომ ისრები ქსოვილის კიდის პარალელური იყოს, და თითოეული ნაწილი ამოჭერით მასზე მითითებული რაოდენობით. საკონტროლო ნიშნულები 3 მმ-იანი პატარა ჭრილებით გადაიტანეთ.'
  ),
  interfacing: b(
    'Fuse the interfacing to the wrong side of the pieces marked "interfacing" (press, do not slide the iron) and let them cool before moving.',
    'ფლიზელინი მიაწებეთ „ფლიზელინი“-ით მონიშნული ნაწილების უკანა მხარეს (გააუთოვეთ დაჭერით, არ გადაასრიალოთ უთო) და გაგრილებამდე ნუ დაძრავთ.'
  ),
  shoulders: b(
    'Place the front and back right sides together and sew the shoulder seams with the printed seam allowance. Press the seams towards the back.',
    'წინა და უკანა ნაწილები დააწყვეთ ზედაპირებით ერთმანეთისკენ და გაიკერეთ მხრის ნაკერები დაბეჭდილი ნაკერის დაშვებით. ნაკერები გააუთოვეთ უკანა ნაწილისკენ.'
  ),
  neckband: b(
    'Fold the rib neck binding in half lengthways and join its short ends into a ring. Divide the ring and the neckline into four equal parts, pin them together and sew with a stretch stitch, stretching the band slightly. Press the seam towards the garment.',
    'რიბანის ყელის ზოლი სიგრძეზე შუაზე გაკეცეთ და მოკლე ბოლოები რგოლად შეაერთეთ. რგოლი და ყელის ამოჭრა ოთხ თანაბარ ნაწილად გაყავით, ჩამაგრეთ და გაიკერეთ გაჭიმვადი ნაკერით, ზოლი ოდნავ გაჭიმეთ. ნაკერი გააუთოვეთ ნაწარმისკენ.'
  ),
  binding: b(
    'Finish the neckline and armholes with the bias binding: sew it to the right side, fold it over the raw edge to the inside, press and topstitch close to the fold.',
    'ყელისა და მკლავის ამოჭრები გაამუშავეთ ირიბი ლენტით (ბიასით): ზედა მხარეს მიკერეთ, ნაჭრის ნაპირზე შიგნით გადაიტანეთ, გააუთოვეთ და ნაკეცთან ახლოს გაიკერეთ.'
  ),
  sleeves: b(
    'Match the sleeve centre notch with the shoulder seam and the side notches with the underarm notches. Pin and sew each sleeve into its armhole while the garment is still flat (before the side seams). Press the seam towards the sleeve.',
    'სახელოს ცენტრალური საკონტროლო ნიშნული მხრის ნაკერს შეუთავსეთ, გვერდითი საკონტროლო ნიშნულები კი იღლიის საკონტროლო ნიშნულებს. დაამაგრეთ და მიკერეთ თითო სახელო ამოჭრაში, სანამ ნაწარმი ჯერ ბრტყელია (გვერდითი ნაკერების წინ). ნაკერი გააუთოვეთ სახელოსკენ.'
  ),
  sides: b(
    'With right sides together, sew each side seam in one pass from the sleeve hem (or armhole) down to the garment hem, matching the underarm seams. Finish the raw edges and press the seams towards the back.',
    'ზედაპირებით შიგნით გაიკერეთ თითო გვერდითი ნაკერი ერთი გავლით: სახელოს ბოლოდან (ან ამოჭრიდან) ნაწარმის ბოლომდე, იღლიის ნაკერები ერთმანეთს შეუთავსეთ. ნაპირები დაამუშავეთ და ნაკერები უკანა ნაწილისკენ გააუთოვეთ.'
  ),
  sidesNoSleeve: b(
    'With right sides together, sew the side seams from the armhole down to the hem. Finish the raw edges and press the seams towards the back.',
    'ზედაპირებით შიგნით გაიკერეთ გვერდითი ნაკერები ამოჭრიდან ბოლომდე. ნაპირები დაამუშავეთ და ნაკერები უკანა ნაწილისკენ გააუთოვეთ.'
  ),
  cuffs: b(
    'Fold each rib cuff in half, join the short ends into a ring, and sew it to the sleeve hem matching the quarter marks; stretch the cuff slightly while sewing.',
    'თითო რიბანის მანჟეტი შუაზე გაკეცეთ, მოკლე ბოლოები რგოლად შეაერთეთ და მიაკერეთ სახელოს ბოლოს, მეოთხედების ნიშნები შეუთავსეთ; კერვისას მანჟეტი ოდნავ გაჭიმეთ.'
  ),
  hemBand: b(
    'Join the short ends of the rib hem band into a ring and sew it to the lower edge, matching the quarter marks and stretching it slightly.',
    'რიბანის ქვედა ზოლის მოკლე ბოლოები რგოლად შეაერთეთ და მიაკერეთ ქვედა კიდეს, მეოთხედების ნიშნები შეუთავსეთ და ოდნავ გაჭიმეთ.'
  ),
  hem: b(
    'Fold the hem up by the printed hem allowance (turn the raw edge under once, press, then fold again), pin and topstitch. Use a twin needle or zig-zag on knit fabric. Press.',
    'ქვედა ნაპირი აკეცეთ დაბეჭდილი ნაკეცის დაშვების ზომით (ნაპირი ერთხელ შიგნით შეკეცეთ, გააუთოვეთ და ხელახლა გადაკეცეთ), ჩამაგრეთ და გაიკერეთ. ტრიკოტაჟზე გამოიყენეთ ორმაგი ნემსი ან ზიგზაგი. გააუთოვეთ.'
  ),
  patchPocket: b(
    'Fold the pocket top over twice and stitch it. Press the other three edges under by the seam allowance, place the pocket on the garment at the position you like (check on the body), pin and topstitch along the sides and bottom, reinforcing the top corners.',
    'ჯიბის ზედა კიდე ორჯერ გადააკეცეთ და გაიკერეთ. დანარჩენი სამი კიდე ნაკერის დაშვების ზომით შიგნით შეკეცეთ და გააუთოვეთ, ჯიბე ნაწარმზე სასურველ ადგილას მოათავსეთ (სხეულზე შეამოწმეთ), ჩამაგრეთ და გვერდებსა და ქვედა კიდეზე გაიკერეთ, ზედა კუთხეები გაამაგრეთ.'
  ),
  weltPocket: b(
    'Prepare the pocket: sew the pocket piece to the front at the marked place, cut the opening, turn the welt/pocket bag inside, press and topstitch the opening; close the pocket bag edges.',
    'ჯიბე მოამზადეთ: ჯიბის ნაწილი მონიშნულ ადგილას მიკერეთ წინა ნაწილზე, გაჭერით ხვრელი, ლენტი/ტომარა შიგნით გადაატრიალეთ, გააუთოვეთ და ხვრელის ირგვლივ გაიკერეთ; ჯიბის ტომარას კიდეები შეკერეთ.'
  ),
  kangaroo: b(
    'Press the pocket top and bottom hems, sew them, then pin the pocket to the front and topstitch both slanted sides; leave the top and bottom open for the hands.',
    'კენგურუს ჯიბის ზედა და ქვედა ნაპირები დააკეცეთ და გაიკერეთ, შემდეგ ჯიბე წინა ნაწილზე ჩამაგრეთ და ორივე დახრილი გვერდი გაიკერეთ; ზედა და ქვედა მხარე ხელებისთვის ღია დატოვეთ.'
  ),
  hood: b(
    'Sew the two hood sides together along the curved back edge. Hem the front face opening, then pin the hood to the neckline (centre back to the back neck, hood front to the front edges) and sew.',
    'ორი კაპიუშონის გვერდი მომრგვალებულ უკანა ხაზზე შეკერეთ. სახის ამოჭრა დაამუშავეთ, შემდეგ კაპიუშონი ყელის ამოჭრაზე ჩამაგრეთ (უკანა ცენტრი – უკანა ყელს, წინა ნაწილი – წინა კიდეებს) და გაიკერეთ.'
  ),
  zip: b(
    'Insert the zip: place it face down on the right side of one front edge, sew it, repeat on the other side, turn, press and topstitch both sides so the teeth meet at the centre front. Check it opens smoothly before cutting the tape.',
    'ელვა ჩაიკერეთ: ერთი წინა კიდის სწორ მხარეზე ელვა სახით ქვემოთ დაადეთ და მიკერეთ, იგივე გაიმეორეთ მეორე მხარეს, გადაატრიალეთ, გააუთოვეთ და ორივე მხარე გაიკერეთ, რომ კბილები წინა ცენტრში შეხვდეს. ლენტის დაჭრამდე შეამოწმეთ, რომ ელვა თავისუფლად იხსნება.'
  ),
  buttons: b(
    'Mark and sew the buttonholes on the right front (the left front for a women\'s garment) spaced evenly, then sew the buttons to match. Press the finished placket.',
    'თანაბარი დაშორებით მონიშნეთ და გაიკერეთ საღილე ხვრელები მარჯვენა წინა ნაწილზე (ქალის ნაწარმზე – მარცხენაზე), შემდეგ შესაბამის ადგილას მიკერეთ ღილები. დასრულებული ღილების ზოლი გააუთოვეთ.'
  ),
  facing: b(
    'Sew the interfaced front facings to the front edges and neckline, trim and clip the curves, turn them to the inside, press and understitch or topstitch.',
    'ფლიზელინიანი წინა შიდა ზოლები მიკერეთ წინა კიდეებსა და ყელის ამოჭრას, მრუდებზე ჭარბი ნაჭერი შეაჭერით და გაჭერით, შიგნით გადაატრიალეთ, გააუთოვეთ და გაიკერეთ.'
  ),
  collarJacket: b(
    'Sew the two collar pieces right sides together along the outer edge, turn, press, then attach the collar to the neckline between the notches and finish the seam.',
    'საყელოს ორი ნაწილი სწორი მხარეებით შეკერეთ გარე კიდეზე, გადაატრიალეთ, გააუთოვეთ, შემდეგ საყელო საკონტროლო ნიშნულებს შორის მიაკერეთ ყელის ამოჭრას და ნაკერი დაამუშავეთ.'
  ),
  collarShirt: b(
    'Make the collar and the collar stand (interfaced): sew the collar pieces, turn and press, sandwich the collar between the two stand pieces, sew along the top, then attach the stand to the neckline and topstitch.',
    'გააკეთეთ საყელო და საყელოს სადგარი (ფლიზელინით): საყელოს ნაწილები შეკერეთ, გადაატრიალეთ და გააუთოვეთ, საყელო ბაზის ორ ნაწილს შორის მოათავსეთ, ზედა კიდეზე გაიკერეთ, შემდეგ ბაზა ყელის ამოჭრას მიაკერეთ და გაიკერეთ.'
  ),
  shirtCuffs: b(
    'Interface the cuffs, sew them closed at the ends, attach them to the sleeve hems (gather or pleat the sleeve to fit) and topstitch all around.',
    'მანჟეტები ფლიზელინით გააძლიერეთ, ბოლოები შეკერეთ, სახელოს ბოლოს მიაკერეთ (საჭიროებისამებრ სახელო აკრიფეთ ან დააჩუქეთ) და ირგვლივ გაიკერეთ.'
  ),
  crotch: b(
    'Sew the front pieces together along the centre front curve, and the back pieces along the centre back curve. Then match the two crotch seams, pin the inseams from hem to hem and sew them in one pass.',
    'წინა ნაწილები წინა ცენტრალურ მრუდზე შეკერეთ, უკანა ნაწილები – უკანა ცენტრალურ მრუდზე. შემდეგ ორი საფეხვის ნაკერი შეუთავსეთ, ფეხის შიდა ნაკერები ბოლოდან ბოლომდე ჩამაგრეთ და ერთი გავლით გაიკერეთ.'
  ),
  trouserSides: b(
    'Pin the front and back legs right sides together and sew the outer side seams from waist to hem. Finish the seam allowances and press them towards the back.',
    'წინა და უკანა ტოტები ზედაპირებით შიგნით ჩამაგრეთ და გაიკერეთ გარე გვერდითი ნაკერები წელიდან ბოლომდე. ნაკერის დაშვებები დაამუშავეთ და უკანა ნაწილისკენ გააუთოვეთ.'
  ),
  pocketBags: b(
    'Sew the pocket bags to the side-seam openings of the front legs, turn them inside, topstitch the opening edge and baste the pockets to the waist before the waistband.',
    'ჯიბის ტომრები წინა ტოტების გვერდითი ნაკერების ხვრელებს მიკერეთ, შიგნით გადაატრიალეთ, ხვრელის კიდე გაიკერეთ და წელზე წინასწარ მიაკერეთ ქამრის დამატებამდე.'
  ),
  waistbandElastic: b(
    'Fold the waistband in half lengthways and sew it to the waist edge, leaving a 4 cm gap at the back. Thread the elastic through, overlap and sew its ends, then close the gap and topstitch the waistband.',
    'წელის ქამარი სიგრძეზე შუაზე გაკეცეთ და წელის კიდეს მიაკერეთ, უკან 4 სმ ღია დატოვეთ. გაუყარეთ რეზინი, ბოლოები გადაფარეთ და შეკერეთ, შემდეგ ხვრელი დახურეთ და ქამარი გაიკერეთ.'
  ),
  waistCasing: b(
    'Fold the waist edge over by the casing allowance, sew it down leaving a 4 cm gap, thread the elastic through, overlap and sew the ends, then close the gap.',
    'წელის კიდე გადააკეცეთ ტუნელის დაშვების ზომით, გაიკერეთ და 4 სმ ღია დატოვეთ, გაუყარეთ რეზინი, ბოლოები გადაფარეთ და შეკერეთ, შემდეგ ხვრელი დახურეთ.'
  ),
  skirtSides: b(
    'With right sides together sew the two side seams, finish the edges and press the seams towards the back.',
    'ზედაპირებით შიგნით შეკერეთ ორი გვერდითი ნაკერი, ნაპირები დაამუშავეთ და ნაკერები უკანა ნაწილისკენ გააუთოვეთ.'
  ),
  apronHems: b(
    'Press and sew a narrow double hem along all the outer edges of the apron body (sides, neckline curves and bottom).',
    'წინსაფრის ძირითადი ნაწილის ყველა გარე კიდეზე (გვერდები, ყელის მრუდები და ქვედა კიდე) გააუთოვეთ და გაიკერეთ ვიწრო ორმაგი ნაკეცი.'
  ),
  apronStraps: b(
    'Fold the neck strap and the two waist ties in half lengthways, sew the long edge and one short end, turn and press. Sew the neck strap to the top corners of the bib and the ties to the waist sides, reinforcing with a small square of stitching.',
    'კისრის ზოლი და ორი წელის ზოლი სიგრძეზე შუაზე გაკეცეთ, გრძელი კიდე და ერთი მოკლე ბოლო შეკერეთ, გადაატრიალეთ და გააუთოვეთ. კისრის ზოლი მიკერეთ წინსაფრის ზედა კუთხეებს, წელის ზოლები – წელის გვერდებს და გაამაგრეთ პატარა კვადრატული ნაკერით.'
  ),
  hatCrown: b(
    'Sew the side band into a ring, then pin the crown circle to the ring (use the four notches to space it evenly) and sew. Do the same for the lining.',
    'გვერდითი ზოლი რგოლად შეკერეთ, შემდეგ თავის წრე რგოლს ჩამაგრეთ (ოთხი საკონტროლო ნიშნულით თანაბრად გაანაწილეთ) და მიკერეთ. იგივე გააკეთეთ სარჩულისთვისაც.'
  ),
  hatBrim: b(
    'Join the two brim halves into a ring (two layers for a firm brim), turn and topstitch the outer edge in rows 8 mm apart. Attach the brim to the crown, then attach the lining and turn the hat through the gap left in the lining; close the gap.',
    'არშიის ორი ნახევარი რგოლად შეაერთეთ (მკვრივი არშიისთვის ორი ფენა), გადაატრიალეთ და გარე კიდე 8 მმ დაშორებით რამდენიმე რიგად გაიკერეთ. არშია მიაკერეთ თავს, შემდეგ სარჩული და ქუდი სარჩულში დატოვებული ხვრელიდან გადაატრიალეთ; ხვრელი დახურეთ.'
  ),
  scarfSew: b(
    'Place the two scarf panels right sides together and sew around the edge leaving a 15 cm gap on one short end. Clip the corners, turn right side out through the gap, press and close the gap with a ladder stitch or topstitch all round.',
    'შარფის ორი ზოლი ზედაპირებით შიგნით დააწყვეთ და გარშემო შეკერეთ, ერთ მოკლე ბოლოზე 15 სმ ღია დატოვეთ. კუთხეები შეაჭერით, ხვრელიდან სწორ მხარეზე გადაატრიალეთ, გააუთოვეთ და ხვრელი ფარული ნაკერით დახურეთ ან ირგვლივ გაიკერეთ.'
  ),
  toteBag: b(
    'Sew the inner pocket onto one panel. Fold and sew the straps, pin them to the right side of the panels at the marked positions. Sew the two panels right sides together along the sides and bottom, box the corners if you like, hem the top and turn right side out.',
    'შიდა ჯიბე ერთ პანელზე მიკერეთ. სახელურები დაკეცეთ და გაიკერეთ, პანელების სწორ მხარეზე მონიშნულ ადგილას ჩამაგრეთ. ორი პანელი ზედაპირებით შიგნით გვერდებსა და ძირზე შეკერეთ, სურვილისამებრ კუთხეები „ყუთად“ შეკერეთ, ზედა კიდე დაკეცეთ და გადაატრიალეთ.'
  ),
  sidePanels: b(
    'Optional colour-block: sew each side panel between the front and back leg along the outer side seam (front leg, panel, back leg), right sides together, then press the seams towards the panel and topstitch them. Skip this step if you leave the panels out and sew the legs together directly.',
    'სურვილისამებრ ფერადი ჩანართი: თითო გვერდითი ზოლი ჩაუკერეთ წინა და უკანა ტოტს შორის გარე გვერდით ნაკერზე (წინა ტოტი, ზოლი, უკანა ტოტი), ზედაპირებით შიგნით, ნაკერები გააუთოვეთ ზოლისკენ და გადაუხვიეთ ზედა ნაკერით. თუ ზოლებს არ იყენებთ, ეს ეტაპი გამოტოვეთ და ტოტები პირდაპირ შეკერეთ.',
  ),
  waistDrawstring: b(
    'Make two small buttonholes (or vertical slots) on the front of the waistband, centred 2 cm apart. Fold the waistband in half lengthways, sew it to the waist edge leaving a 4 cm gap at the back, thread the elastic through, close the gap, then pull the drawstring through the front openings and knot both ends.',
    'წელის ქამრის წინა მხარეს გააკეთეთ ორი პატარა ღილის ნახვრეტი (ან ვერტიკალური ჭრილი), ერთმანეთისგან 2 სმ-ზე, ცენტრში. ქამარი სიგრძეზე შუაზე გაკეცეთ და მიაკერეთ წელის კიდეს, უკან 4 სმ ღია დატოვეთ, გაუყარეთ რეზინი, ღია ადგილი დახურეთ, შემდეგ ბაწარი გაიყარეთ წინა ნახვრეტებში და ორივე ბოლოზე კვანძი გააკეთეთ.',
  ),
  ankleCuffs: b(
    'Fold each rib ankle cuff in half, join the short ends into a ring and sew it to the leg hem, matching the quarter marks and stretching the cuff slightly. Press the seam towards the leg and topstitch if you like.',
    'ტერფის რიბანის თითო მანჟეტი შუაზე გაკეცეთ, მოკლე ბოლოები რგოლად შეაერთეთ და მიაკერეთ ტოტის ქვედა კიდეს, მეოთხედების ნიშნულები შეუსაბამეთ და მანჟეტი ოდნავ გაჭიმეთ. ნაკერი გააუთოვეთ ტოტისკენ და სურვილისამებრ გადაუხვიეთ ზედა ნაკერით.',
  ),
  press: b(
    'Final press: trim loose threads, press every seam once more, check the fit on a body or a toile, and the garment is finished.',
    'ბოლო გაუთოვება: ზედმეტი ძაფები მოაჭერით, ყველა ნაკერი კიდევ ერთხელ გააუთოვეთ, ნაწარმი სხეულზე ან საცდელ ვერსიაზე შეამოწმეთ – და ნაწარმი მზადაა.'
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
  tshirt: [b('Matching thread', 'შესაბამისი ძაფი'), b('Ballpoint / jersey needle 80/12', 'ბურთულიანი / ტრიკოტაჟის ნემსი 80/12'), b('Twin needle or zig-zag for the hem', 'ორმაგი ნემსი ან ზიგზაგი ქვედა ნაპირისთვის'), b('Pins or clips, fabric scissors or rotary cutter', 'ქინძისთავები ან სამაგრები, მაკრატელი ან როტაციული დანა')],
  dress: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 80/12', 'უნივერსალური ნემსი 80/12'), b('Hidden zip 35–50 cm (optional)', 'ფარული ელვა 35–50 სმ (სურვილისამებრ)'), b('Bias binding or self-fabric bias', 'ირიბი ლენტი (ბიასი) ან იგივე ქსოვილის ირიბი ზოლი')],
  skirt: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 80/12', 'უნივერსალური ნემსი 80/12'), b('Elastic 25 mm, waist measurement minus 10%', 'რეზინი 25 მმ, წელის გარშემოწერილობას მინუს 10%'), b('Safety pin to thread the elastic', 'რეზინის გასაყრელი თმის ქინძისთავი')],
  hoodie: [b('Matching thread', 'შესაბამისი ძაფი'), b('Ballpoint needle 90/14', 'ბურთულიანი ნემსი 90/14'), b('Open-end zip, garment length', 'გამხსნელი ელვა, ნაწარმის სიგრძის'), b('Rib knit for cuffs and hem band', 'რიბანა მანჟეტებისა და ქვედა ზოლისთვის'), b('Optional drawcord and eyelets for the hood', 'სურვილისამებრ ზონარი და ლითონის რგოლები კაპიუშონისთვის')],
  vest: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 90/14', 'უნივერსალური ნემსი 90/14'), b('Fusible interfacing (light)', 'ფლიზელინი (მსუბუქი)'), b('5–6 buttons or a zip', '5–6 ღილი ან ელვა'), b('Bias binding for armholes', 'ირიბი ლენტი (ბიასი) მკლავის ამოჭრებისთვის')],
  trousers: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal or denim needle 90/14', 'უნივერსალური ან ჯინსის ნემსი 90/14'), b('Elastic 30–40 mm or zip + button', 'რეზინი 30–40 მმ ან ელვა + ღილი'), b('Fusible interfacing for the waistband', 'ფლიზელინი წელის ქამრისთვის')],
  shorts: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 80/12', 'უნივერსალური ნემსი 80/12'), b('Elastic 30–40 mm for the waist', 'რეზინი 30–40 მმ წელზე'), b('Safety pin', 'თმის ქინძისთავი')],
  apron: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 90/14', 'უნივერსალური ნემსი 90/14'), b('Optional D-rings for an adjustable neck strap', 'სურვილისამებრ D-რგოლები რეგულირებადი კისრის ზოლისთვის')],
  jacket: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 90/14', 'უნივერსალური ნემსი 90/14'), b('Open-end zip, garment length', 'გამხსნელი ელვა, ნაწარმის სიგრძის'), b('Rib knit for cuffs and hem band', 'რიბანა მანჟეტებისა და ქვედა ზოლისთვის'), b('Fusible interfacing for the collar', 'ფლიზელინი საყელოსთვის')],
  shirt: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 80/12', 'უნივერსალური ნემსი 80/12'), b('Fusible interfacing (collar, stand, cuffs, placket)', 'ფლიზელინი (საყელო, ბაზა, მანჟეტები, ღილების ზოლი)'), b('8–10 buttons (11 mm)', '8–10 ღილი (11 მმ)')],
  hat: [b('Matching thread', 'შესაბამისი ძაფი'), b('Universal needle 90/14', 'უნივერსალური ნემსი 90/14'), b('Light fusible interfacing for the brim (optional)', 'მსუბუქი ფლიზელინი არშიისთვის (სურვილისამებრ)')],
  scarf: [b('Matching thread', 'შესაბამისი ძაფი'), b('Ballpoint needle 90/14 for knits', 'ბურთულიანი ნემსი 90/14 ტრიკოტაჟისთვის')],
  sweatshirt: [b('Matching thread', 'შესაბამისი ძაფი'), b('Ballpoint needle 90/14', 'ბურთულიანი ნემსი 90/14'), b('Rib knit with 5% elastane for neckband, cuffs and hem band', 'რიბანა 5% ელასტანით ყელის, მანჟეტებისა და ქვედა ზოლისთვის')],
  joggers: [b('Matching thread', 'შესაბამისი ძაფი'), b('Ballpoint needle 90/14', 'ბურთულიანი ნემსი 90/14'), b('Elastic 30–40 mm for the waist', 'რეზინი 30–40 მმ წელზე'), b('Drawstring cord 5–6 mm (or a fabric tie) and 2 eyelets or buttonholes', 'ბაწარი 5–6 მმ (ან ქსოვილის ზოლი) და 2 ილეთი ან ღილის ნახვრეტი'), b('Rib knit with 5% elastane for the ankle cuffs', 'რიბანა 5% ელასტანით ტერფის მანჟეტებისთვის')],
  tracksuit: [b('Matching thread', 'შესაბამისი ძაფი'), b('Ballpoint needle 90/14', 'ბურთულიანი ნემსი 90/14'), b('Rib knit with 5% elastane for neckband, cuffs, hem band and ankle cuffs', 'რიბანა 5% ელასტანით ყელის, მანჟეტების, ქვედა ზოლისა და ტერფის მანჟეტებისთვის'), b('Elastic 30–40 mm for the waist', 'რეზინი 30–40 მმ წელზე'), b('Drawstring cord 5–6 mm (or a fabric tie) and 2 eyelets or buttonholes', 'ბაწარი 5–6 მმ (ან ქსოვილის ზოლი) და 2 ილეთი ან ღილის ნახვრეტი')],
  tote: [b('Strong thread', 'მტკიცე ძაფი'), b('Heavy-duty needle 90/14', 'მძლავრი ნემსი 90/14'), b('Optional interfacing for the straps and a magnetic snap', 'სურვილისამებრ ფლიზელინი სახელურებისთვის და მაგნიტური სამაგრი')],
};
