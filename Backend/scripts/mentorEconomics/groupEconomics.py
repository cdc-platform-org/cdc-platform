"""
Course Mentor group unit economics (docs/MENTOR_GROUP_UNIT_ECONOMICS.md): per-student AI cost in 3 scenarios, the price that keeps an 85% margin,
and the teacher model (2 free groups + paid groups). Everything is derived from the code: prompt sizes are MEASURED by rendering the real prompts
(dumpPrompts.ts) and counting gpt-4o tokens (tiktoken o200k_base); prices, caps and limits mirror Backend/src/config/aiCostBudget.ts and
courseMentorPricing.ts. Voice is excluded.

Run:  cd Backend && npx ts-node --transpile-only scripts/mentorEconomics/dumpPrompts.ts prompts.json
      python -I scripts/mentorEconomics/groupEconomics.py prompts.json        (needs: pip install tiktoken)
"""
import sys
import json
FX = 2.7
PRICE = {'mini': (0.15, 0.60), 'main': (2.5, 10.0)}  # USD per 1M tokens (config/aiCostBudget.ts)
FEE = 0.03          # card fee assumed by the code (courseMentorPricing.ts)
MARGIN = 0.85
K = 1 - MARGIN - FEE  # share of price that may go to AI cost = 0.12
import tiktoken
_enc = tiktoken.get_encoding('o200k_base')
tok = {k: len(_enc.encode(v)) for k, v in json.load(open(sys.argv[1], encoding='utf-8')).items()}
def gel(model, tin, tout):
    pin, pout = PRICE[model]
    return (tin * pin + tout * pout) / 1e6 * FX

STUDENT_MSG, MENTOR_REPLY = 54, 400   # tokens (measured sample ~54 / ~300; mentor allowed ~180 words, cap 900 -> 400 used)
PAIR = STUDENT_MSG + MENTOR_REPLY
def chat_turn(k):                      # k-th student message of a lesson on gpt-4o-mini; history = up to 16 messages (8 pairs)
    hist = min(k - 1, 8) * PAIR
    return gel('mini', tok['tutor_system'] + 20 + hist + STUDENT_MSG, MENTOR_REPLY)
def esc_turn(k):                       # gpt-4o turn: 2 sources, history trimmed to 8 messages (4 pairs)
    hist = min(k - 1, 4) * PAIR
    return gel('main', tok['tutor_system_escalated'] + hist + STUDENT_MSG, 450)
C = {
 'opening':  gel('mini', tok['tutor_system'] + tok['opening'], MENTOR_REPLY),
 'practice': gel('mini', tok['tasks_practice'], 1800),      # 4 tasks JSON
 'homework': gel('main', tok['tasks_homework'], 1300),      # 2 tasks
 'test':     gel('main', tok['test10'], 3600),              # 10 questions
 'grade':    gel('main', (tok['grading_short'] + tok['grading_long']) / 2 * 0.8 + 100, 330),
 'eval':     gel('main', tok['eval'], 500),
 'remedial': gel('mini', tok['remedial'], 1500),
 'ocr_page': gel('main', 1500, 800),
 'theory':   gel('main', tok['theory'], 2800) * 1.2,        # once per lesson+language for the WHOLE class; +20% for the retry under 600 words
}
def chat_cost(n, esc):
    # first `esc` of the turns after the 3rd go to gpt-4o instead (daily cap 3)
    total = 0
    for k in range(1, n + 1):
        total += esc_turn(k) if (k > 3 and k <= 3 + esc) else chat_turn(k)
    return total

SCEN = {  # per MONTH; per lesson activity
 'light':  dict(lessons=4,  chat=6,  esc=0, practice=1, homework=0, test=0,   grade=2, evalu=1, remedial=0,   ocr=0),
 'medium': dict(lessons=8,  chat=12, esc=1, practice=1, homework=1, test=0.5, grade=3, evalu=1, remedial=0.5, ocr=0),
 'active': dict(lessons=16, chat=25, esc=2, practice=2, homework=1, test=1,   grade=5, evalu=1, remedial=1,   ocr=0.5),
}
def student(s, theory_share=0.0):
    p = SCEN[s]; L = p['lessons']
    parts = {
      'chat (mini)':      L * (C['opening'] + chat_cost(p['chat'], 0) ),
      'escalation gpt-4o': L * (chat_cost(p['chat'], p['esc']) - chat_cost(p['chat'], 0)),
      'practice tasks':   L * p['practice'] * C['practice'],
      'homework':         L * p['homework'] * C['homework'],
      'lesson test':      L * p['test'] * C['test'],
      'grading':          L * (p['grade'] * C['grade'] + p['ocr'] * C['ocr_page']),
      'evaluation':       L * p['evalu'] * C['eval'],
      'remedial':         L * p['remedial'] * C['remedial'],
      'theory share':     L * theory_share,
    }
    return parts
if __name__ == '__main__':
    print('unit costs GEL', {k: round(v, 4) for k, v in C.items()})
    print('chat turn k=1,4,9', [round(chat_turn(k), 4) for k in (1, 4, 9)], 'esc k=5', round(esc_turn(5), 4))
    for s in SCEN:
        parts = student(s)
        tot = sum(parts.values())
        cap = 4.9
        print(f"\n{s}: total {tot:.2f} GEL (cap 4.9 -> billed {min(tot, cap):.2f})")
        for k, v in parts.items(): print(f"   {k:20s}{v:7.3f}")
        print(f"   price for 85% margin: {tot / K:.1f} GEL ; margin at 29 GEL: {(1 - (min(tot,cap) / 29) - FEE) * 100:.1f}%")

# ---------------------------------------------------------------- group economics
CAP_MENTOR, CAP_BASIC = 4.9, 1.2
MIX = {'light': 0.30, 'medium': 0.50, 'active': 0.20}
LESSONS_PER_GROUP_MONTH = 8      # the class meets ~2x a week
TEACHER_OVERHEAD = 2.0           # GEL/group/month: planner runs (~1-3 GEL each, ~5 per course, spread over ~6 months) + teacher analytics summaries (estimate)
def mentor_cost(s): return min(sum(student(s).values()), CAP_MENTOR)
def basic_cost(s):
    p = SCEN[s]; L = p['lessons']
    msgs = {'light': 2, 'medium': 3, 'active': 3}[s]   # trial chat: max 3 a day
    chat = sum(chat_turn(k) for k in range(1, msgs + 1))
    grades = min(L * p['grade'], 20)
    return min(L * chat + grades * C['grade'], CAP_BASIC)
MIX_MENTOR = sum(MIX[s] * mentor_cost(s) for s in MIX)
MIX_BASIC = sum(MIX[s] * basic_cost(s) for s in MIX)
SHARED_BASIC_SETS = LESSONS_PER_GROUP_MONTH * (C['practice'] + C['homework'])   # one practice+homework per lesson, built once for the class
THEORY = LESSONS_PER_GROUP_MONTH * C['theory']
def group_cost(students, tier='mentor'):
    per = MIX_MENTOR if tier == 'mentor' else MIX_BASIC
    shared = THEORY + (SHARED_BASIC_SETS if tier == 'basic' else 0)
    return students * per + shared + TEACHER_OVERHEAD
def price_for(cost): return cost / K

if __name__ == '__main__':
    print('\n=== basic cost/student', {s: round(basic_cost(s), 2) for s in SCEN}, 'mix', round(MIX_BASIC, 2))
    print('mentor mix cost/student', round(MIX_MENTOR, 2), ' theory/group-month', round(THEORY, 2), ' basic shared sets', round(SHARED_BASIC_SETS, 2))
    print('\n--- 1 paid group, flat price for 85% (mentor tier, mix)')
    for fill in (10, 15, 20, 30):
        c = group_cost(fill); print(f'  fill {fill:2d}: cost {c:6.1f}  price@85% {price_for(c):6.0f}  per student {price_for(c)/fill:5.1f}')
    print('  worst case all 30 hit cap:', round(30 * CAP_MENTOR + THEORY + TEACHER_OVERHEAD, 1), '-> price', round(price_for(30 * CAP_MENTOR + THEORY + TEACHER_OVERHEAD)))
    for F in (30, 15):
        print(f'\n=== free groups limit {F}')
        for tier in ('mentor', 'basic'):
            for label, fill in (('avg 2/3', round(F * 2 / 3)), ('full', F)):
                c2 = 2 * group_cost(fill, tier)
                print(f'  tier {tier:6s} fill {label:8s} ({2*fill:2d} students): subsidy cost/month {c2:7.1f} GEL ({c2/FX*0 + c2/2.7:.1f} USD)')
        print('  paid group price (paid limit 30, full 30, mentor tier) to hold 85% blended incl. subsidy:')
        paid_full = group_cost(30)
        paid_avg = group_cost(20)
        for tier in ('mentor', 'basic'):
            sub_full = 2 * group_cost(F, tier); sub_avg = 2 * group_cost(round(F * 2 / 3), tier)
            row = []
            for n in (1, 2, 3, 5, 10):
                row.append(f'n={n}: full {price_for(paid_full + sub_full / n):5.0f} / avg {price_for(paid_avg + sub_avg / n):5.0f}')
            print(f'   free tier {tier:6s} (price per paid group, both fills subsidised at: full / avg)  ' + ' | '.join(row))
    print('\nstandalone paid group (no subsidy): full 30', round(price_for(group_cost(30))), ' avg 20', round(price_for(group_cost(20))))


# ---------------------------------------------------------------- margin check at candidate prices
if __name__ == '__main__':
    def margin(P, n, F, tier, paid_fill, free_fill):
        rev = n * P
        cost = n * group_cost(paid_fill) + 2 * group_cost(free_fill, tier)
        return 1 - (cost + FEE * rev) / rev
    print('students-pay model: 29 GEL MENTOR, mix margin %.1f%%, active-capped %.1f%%' % ((1 - MIX_MENTOR / 29 - FEE) * 100, (1 - 4.9 / 29 - FEE) * 100))
    print('BASIC 7 GEL: mix cost %.2f -> margin %.1f%%, cap-hit %.1f%%' % (MIX_BASIC, (1 - MIX_BASIC / 7 - FEE) * 100, (1 - 1.2 / 7 - FEE) * 100))
    print('price/student for 85%%: mix %.1f, cap %.1f, per scenario %s' % (MIX_MENTOR / K, 4.9 / K, {s: round(mentor_cost(s) / K, 1) for s in SCEN}))
    print('BASIC price for 85%%: mix %.1f, cap %.1f' % (MIX_BASIC / K, 1.2 / K))
    for P in (590, 640, 700):
        for (F, tier) in ((30, 'mentor'), (15, 'mentor'), (30, 'basic'), (15, 'basic')):
            row = []
            for n in (1, 2, 3, 5):
                row.append('%d:%.1f/%.1f' % (n, 100 * margin(P, n, F, tier, 30, F), 100 * margin(P, n, F, tier, 20, round(F * 2 / 3))))
            print(f'P={P} free {F} {tier:6s} margin full/avg  ' + '  '.join(row))
