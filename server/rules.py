"""Who may write what for Shades CRM. Every write passes through check() on the server.

role: 'admin' | 'sales' | 'impl' | 'accounts' | None
old: stored document or None; new: document as it would be stored, or None for delete.
Returns None if allowed, otherwise a short reason shown to the user.
"""
import math
import re

STAMPS = {'byId', 'byName', 'at'}
ACTOR_FIELDS = ('byId', 'bookedById', 'costingById', 'closedById', 'tallyCogsById', 'gateById',
                'postedById', 'approvedById', 'accById')
MONEY = ('sale', 'amount', 'ex', 'vat', 'total', 'qty', 'rate', 'receivedAmt', 'tallyCogs',
         'fabDays', 'paintDays', 'opening', 'accAmt')
EPS = 0.0005

SALE_CHANNELS = ('commercial_admin', 'sales_admin', 'standard')
JOB_CATEGORIES = ('Commercial Projects', 'Events', 'Residential', '3rd Party Goods', 'General')
ITEM_CATS = ('fab', 'thirdparty', 'svc_in', 'svc_out')
DRAWING_KINDS = ('fabrication', 'site')

SALES_JOB = {'cust', 'phone', 'loc', 'desc', 'sale', 'tally', 'saleChannel', 'jobCategory', 'items', 'drawings'} | STAMPS
# Everything the booking form writes; workflow fields (costing, delivery, install, closing) start empty.
SALES_BOOKING = SALES_JOB | {'job', 'group', 'status', 'statusManual', 'progress', 'costingPending', 'crmOnly', 'bookedAt', 'bookedById'}
IMPL_JOB = {'costingPending', 'costingDoneAt', 'costingById', 'recostAt', 'firstCostedAt', 'costRevs',
            'deliveryDate', 'fabDays', 'paintDays', 'implRemarks', 'fabDoneAt', 'paintDoneAt',
            'deliveredAt', 'deliveredManual', 'installedAt', 'startOn', 'drawings', 'materialOrderedAt'}
IMPL_CLOSED_JOB = {'deliveryDate', 'startOn', 'deliveredAt', 'deliveredManual'}
ACC_BOOK = {'accAt', 'accById', 'accAmt'}  # "booked in the accounting system": only Accounts and Admin
ACCOUNTS_JOB = ACC_BOOK | {'tally', 'tallyCogs', 'tallyCogsById', 'tallyCogsAt', 'closed', 'status', 'statusManual',
                'closedAt', 'closedById'}
ACCOUNTS_STAGE = {'receivedAmt', 'receivedDate', 'tallyMiss', 'cashbookId', 'cashbookName', 'receivedByName'} | STAMPS

CASHBOOK_TYPES = ('Cash', 'Bank', 'Petty Cash', 'Other')

# Kept the same as elementOf() in app/src/core.js.
OTHER_CATS = {'transport / crane', 'food and fuel', 'commission'}
PAINT_CAT = 'powder coating / painting'


def num(value):
    try:
        return float(value or 0)
    except (TypeError, ValueError):
        return 0.0


def is_nonneg(value):
    return not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(value) and value >= 0


def is_records(value):
    return isinstance(value, list) and all(isinstance(x, dict) for x in value)


def changed(old, new):
    return {k for k in (set(old or {}) | set(new or {})) if (old or {}).get(k) != (new or {}).get(k)}


def only_booking(old, new):
    diff = changed(old, new)
    return bool(diff) and diff <= ACC_BOOK


def paid_on(store, cost_id):
    return store.paid_on(cost_id)


def costing_done(store, job_id, job):
    if job.get('recostAt'):
        return False
    if job.get('costingDoneAt'):
        return True
    return not job.get('bookedAt') and any(not c.get('extra') for c in store.by_job('costs', job_id).values()) \
        and not job.get('costingPending')


def validate_drawings(drawings):
    if drawings is None:
        return None
    if not isinstance(drawings, list):
        return 'Drawings must be a list'
    for d in drawings:
        if not isinstance(d, dict) or not isinstance(d.get('id'), str) or not d.get('id'):
            return 'Invalid drawing metadata'
        if d.get('kind') not in DRAWING_KINDS:
            return 'Invalid drawing kind'
    return None


def validate_job(new):
    if new.get('saleChannel') not in (None, '') and new.get('saleChannel') not in SALE_CHANNELS:
        return 'Invalid sale channel'
    if new.get('jobCategory') not in (None, '') and new.get('jobCategory') not in JOB_CATEGORIES:
        return 'Invalid job category'
    items = new.get('items')
    if items is not None:
        if not isinstance(items, list):
            return 'Job items must be a list'
        for item in items:
            if not isinstance(item, dict) or not isinstance(item.get('product'), str) \
                    or not item['product'].strip() or len(item['product']) > 100:
                return 'Invalid product in job items'
            # Products are Admin-managed; the line's category decides whether it takes a supplier.
            if item.get('category') not in ITEM_CATS:
                return 'Choose a category for every item'
            for k in ('itemName', 'supplier'):
                if item.get(k) is not None and not isinstance(item.get(k), str):
                    return f'Item {k} must be text'
            for k in ('qty', 'rate', 'amount'):
                if item.get(k) not in (None, '') and not is_nonneg(item.get(k)):
                    return f'Item {k} must be a number, 0 or more'
            for k in ('variation', 'customSpec', 'note'):
                if item.get(k) is not None and not isinstance(item.get(k), str):
                    return f'Item {k} must be text'
    return validate_drawings(new.get('drawings'))


def cost_element(cost):
    el = cost.get('element')
    if el in ('fab', 'paint', 'other'):
        return el
    cat = str(cost.get('cat') or '').strip().lower()
    return 'paint' if cat == PAINT_CAT else 'other' if cat in OTHER_CATS else 'fab'


def check(store, user_id, role, coll, doc_id, old, new):
    deleting = new is None
    if coll == 'members':
        return None if (role == 'admin' or (doc_id == user_id and old is None and not deleting)) else 'Not allowed'
    if role is None:
        return 'You have no role yet'
    if role == 'admin':
        return None
    if coll == 'log':
        return None if old is None and not deleting else 'The activity log cannot be changed'
    if coll in ('roles', 'meta'):
        return 'Admin only'

    if not deleting:
        for field in MONEY:
            value = new.get(field)
            if value not in (None, '') and value != (old or {}).get(field) and not is_nonneg(value):
                return f'{field} must be a number, 0 or more'

    if coll in ('cash', 'cashbooks'):
        if role != 'accounts' or deleting:
            return 'Accounts only'
        if coll == 'cashbooks' and new.get('type') != (old or {}).get('type') and new.get('type') not in (None, '') + CASHBOOK_TYPES:
            return 'Unknown cash book type'
        return None
    if coll == 'suppliers':
        adding = role == 'sales' and old is None and not deleting  # a new supplier typed on a sale line
        if not adding and (role != 'impl' or deleting):
            return 'Implementation only'
        return None if isinstance(new.get('name'), str) and new['name'].strip() else 'Type the supplier name'
    if coll == 'materials':
        return None if role == 'impl' else 'Implementation only'
    fn = {'jobs': check_job, 'stages': check_stage, 'costs': check_cost,
          'requests': check_request, 'payments': check_payment, 'receipts': check_receipt,
          'extras': check_extra}.get(coll)
    return fn(store, role, doc_id, old, new) if fn else 'Not allowed'


def client_balance(store, job_id, job):
    if job.get('tally') not in (None, ''):
        return num(job['tally'])
    received = sum(num(s.get('receivedAmt')) for s in store.by_job('stages', job_id).values())
    return max(0.0, num(job.get('sale')) - received)


def delivery_unlocked(store, job_id, job):
    if not (job.get('recostAt') or costing_done(store, job_id, job)):
        return False
    if job.get('deliveryDate'):
        return True
    for cost_id, c in store.by_job('costs', job_id).items():
        if cost_element(c) != 'other' and num(c.get('total')) - store.paid_on(cost_id) > EPS:
            return False
    return True


def install_allowed(store, job_id, job):
    stages = list(store.by_job('stages', job_id).items())
    if not any(s.get('gate') for _, s in stages):
        return False
    stages.sort(key=lambda x: (str(x[1].get('due') or '9999'),
                               [int(t) if t.isdigit() else t.lower() for t in re.split(r'(\d+)', x[0])]))
    left = client_balance(store, job_id, job)
    for _, s in reversed(stages):
        open_amount = min(max(0.0, num(s.get('amount')) - num(s.get('receivedAmt'))), left)
        if open_amount > EPS:
            if s.get('gate') != 'completion':
                return False
            left -= open_amount
    return True


def check_job(store, role, job_id, old, new):
    if new is None:
        return 'Jobs cannot be deleted'
    diff = changed(old, new)
    # The "General Cost" record that general material is costed on.
    if job_id == 'GEN' and old is None and role in ('sales', 'impl'):
        ok = set(new) <= {'job', 'cust', 'group', 'status', 'statusManual'} | STAMPS and new.get('job') == 'GEN' \
            and new.get('group') == 'overhead'
        return None if ok else 'Not allowed'
    if role == 'sales':
        if old is None:
            if not new.get('bookedAt') or set(new) - SALES_BOOKING or new.get('tally') is not None \
                    or new.get('job') not in (None, job_id):
                return 'A new sale starts as a provisional booking'
            return validate_job(new)
        if not old.get('bookedAt') or old.get('closed') or old.get('costingDoneAt') or old.get('recostAt'):
            return 'The sale is locked once costing is submitted: ask Admin'
        if diff - SALES_JOB or ('tally' in diff and new.get('tally') is not None):
            return 'Sales can change sale details only'
        return validate_job(new)
    if old is None:
        return 'Only Sales or Admin books a job'
    if role == 'impl':
        if diff - (IMPL_CLOSED_JOB if old.get('closed') else IMPL_JOB):
            return 'Not a field Implementation can change'
        if 'drawings' in diff:
            err = validate_drawings(new.get('drawings'))
            if err:
                return err
        if any(f in diff and old.get(f) for f in ('fabDoneAt', 'paintDoneAt', 'installedAt', 'materialOrderedAt')):
            return 'Only Admin can undo a completed stage'
        if 'deliveredAt' in diff and old.get('deliveredAt') and not old.get('deliveredManual'):
            return 'Only Admin can change a recorded delivery'
        if not old.get('closed'):
            if 'deliveredAt' in diff and new.get('deliveredAt') and not delivery_unlocked(store, job_id, new):
                return 'Delivery needs the lines paid or a committed delivery date'
            if 'installedAt' in diff and new.get('installedAt'):
                if not new.get('deliveredAt'):
                    return 'Mark the delivery first'
                if not install_allowed(store, job_id, old):
                    return 'Installation is waiting for client receipts'
        if 'startOn' in diff and old.get('bookedAt'):
            return 'The start date of a booked job is its booking date'
        before, after = old.get('costRevs') or [], new.get('costRevs') or []
        if 'costRevs' in diff and not isinstance(after, list):
            return 'Invalid re-costing entry'
        if 'costRevs' in diff and (len(after) < len(before) or after[:max(len(before) - 1, 0)] != before[:max(len(before) - 1, 0)]):
            return 'Re-costing history cannot be rewritten'
        if 'costRevs' in diff:
            for rev in after[max(len(before) - 1, 0):]:
                if not isinstance(rev, dict) or type(rev.get('no')) is not int or rev['no'] < 1 \
                        or not isinstance(rev.get('reason', ''), str) or not is_records(rev.get('lines', [])):
                    return 'Invalid re-costing entry'
        if old.get('costingDoneAt') and not new.get('costingDoneAt') and not (new.get('recostAt') and len(after) > len(before)):
            return 'Reopen a submitted cost sheet with Re-cost'
        return None
    if role == 'accounts':
        if diff - ACCOUNTS_JOB:
            return 'Not a field Accounts can change'
        if old.get('closed') and diff & {'closed', 'status', 'closedAt', 'closedById'}:
            return 'Only Admin can reopen a job'
        if 'closed' in diff:
            if not old.get('installedAt'):
                return 'Install the job before closing it'
            if client_balance(store, job_id, new) > EPS:
                return 'Client money is still open on this job'
        return None
    return 'Not allowed'


def check_stage(store, role, doc_id, old, new):
    job_id = (new or old or {}).get('job')
    job = store.get(f'jobs/{job_id}') if job_id else None
    if not job:
        return 'Unknown job'
    if role == 'sales':
        if not job.get('bookedAt') or job.get('closed') or job.get('costingDoneAt') or job.get('recostAt'):
            if old is None or new is None or changed(old, new) - ({'gate', 'gateById'} | STAMPS):
                return 'Payment stages are locked: ask Admin'
            return None
        if new is None:
            return 'This stage has a receipt' if num(old.get('receivedAmt')) else None
        if old and old.get('job') != new.get('job'):
            return 'A stage cannot move to another job'
        if any(num(new.get(f)) != num((old or {}).get(f)) for f in ('receivedAmt', 'tallyMiss')) \
                or new.get('receivedDate') != (old or {}).get('receivedDate'):
            return 'Only Accounts records receipts'
        if num(new.get('amount')) < num(new.get('receivedAmt')) - EPS:
            return 'The stage cannot be less than what was received'
        return None
    if role == 'accounts':
        if old is None or new is None or changed(old, new) - ACCOUNTS_STAGE:
            return 'Accounts records receipts only'
        if num(new.get('receivedAmt')) < num(old.get('receivedAmt')) - EPS:
            return 'Only Admin can undo a receipt'
        if num(new.get('receivedAmt')) > num(old.get('amount')) + EPS:
            return 'More than the stage amount'
        return None
    return 'Not allowed'


EXTRA_KINDS = ('material', 'delivery', 'fixing', 'other')


def check_extra(store, role, doc_id, old, new):
    """The extra-material log: Sales and Implementation add entries, with or without a cost line, and may attach
    the cost line later. Nothing else changes; only Admin can edit or delete an entry."""
    if role not in ('sales', 'impl'):
        return 'Sales, Implementation or Admin adds extra material'
    if new is None or (old is not None and (old.get('costId') or changed(old, new) != {'costId'})):
        return 'The extra material log cannot be changed'
    if old is None:
        if not store.get(f"jobs/{new.get('job')}"):
            return 'Unknown job'
        if new.get('kind') not in EXTRA_KINDS or not isinstance(new.get('desc'), str) or not new['desc'].strip():
            return 'Say what extra is needed'
        if not new.get('costId'):
            return None  # logged only
    cost = store.get(f"costs/{new.get('costId')}")
    if not cost or not cost.get('extra') or cost.get('job') != new.get('job') \
            or (old is not None and cost.get('extraId') != doc_id):
        return 'Unknown extra cost line'
    return None


def check_cost(store, role, doc_id, old, new):
    if role == 'accounts' and old and new and only_booking(old, new):
        return None
    if new and any(new.get(k) is not None and new.get(k) != (old or {}).get(k) for k in ACC_BOOK):
        return 'Only Accounts books entries'
    # A new "extra" line may be added by Sales too, even after the cost sheet is submitted.
    adding_extra = old is None and new is not None and new.get('extra') is True
    if role != 'impl' and not (role == 'sales' and adding_extra):
        return 'Implementation only'
    extra = adding_extra or bool(old and old.get('extra') and (new is None or new.get('extra') is True))
    job_id = (new or old).get('job')
    job = store.get(f'jobs/{job_id}')
    if not job:
        return 'Unknown job'
    if old and new and old.get('job') != new.get('job'):
        return 'A cost line cannot move to another job'
    if job.get('closed'):
        return 'The job is closed'
    if job_id != 'GEN' and not extra and costing_done(store, job_id, job):
        return 'The cost sheet is locked: use Re-cost'
    if old and new and bool(old.get('extra')) != bool(new.get('extra')):
        return 'An extra cost stays an extra cost'
    paid = store.paid_on(doc_id)
    if new is None:
        return 'This line has payments' if paid > EPS else None
    if num(new.get('total')) < paid - EPS:
        return 'Cannot go below what is already paid'
    return None


def requested_not_paid(store):
    """Per cost line: money already on a payment request and still waiting to be paid."""
    paid, open_by_cost = {}, {}
    for p in store.collection('payments').values():
        key = (str(p.get('requestId')), str(p.get('costId')))
        paid[key] = paid.get(key, 0.0) + num(p.get('amount'))
    for request_id, request in store.collection('requests').items():
        lines = request.get('lines')
        for line in lines if isinstance(lines, list) else ():
            if isinstance(line, dict) and not line.get('cancelled'):
                cost_id = str(line.get('costId'))
                waiting = max(0.0, num(line.get('amount')) - paid.get((request_id, cost_id), 0.0))
                open_by_cost[cost_id] = open_by_cost.get(cost_id, 0.0) + waiting
    return open_by_cost


def check_request(store, role, doc_id, old, new):
    if role != 'impl' or new is None:
        return 'Implementation only'
    if old is None:
        lines = new.get('lines')
        if new.get('no') != doc_id or not is_records(lines) or not lines:
            return 'Incomplete request'
        if any(not isinstance(new.get(k, ''), str) for k in ('at', 'note')):
            return 'Incomplete request'
        if any(not isinstance(line.get(k), str) for line in lines for k in ('costId', 'job')) \
                or any(not isinstance(line.get(k) or '', str) for line in lines for k in ('desc', 'supplier')):
            return 'Incomplete request'
        if len({line['costId'] for line in lines}) != len(lines):
            return 'The same cost line is listed twice'
        waiting = requested_not_paid(store)
        for line in lines:
            cost = store.get(f"costs/{line.get('costId')}")
            if not cost or cost.get('job') != line.get('job'):
                return 'Unknown cost line'
            amount = num(line.get('amount'))
            unpaid = num(cost.get('total')) - store.paid_on(line['costId'])
            if amount <= 0 or amount > unpaid + EPS:
                return 'More than is unpaid on the line'
            if amount > unpaid - waiting.get(line['costId'], 0.0) + EPS:
                return 'This money is already on another payment request'
        return None
    if changed(old, new) - {'lines'} or not is_records(new.get('lines')) or len(new['lines']) != len(old.get('lines') or []):
        return 'A sent request can only have lines cancelled'
    for a, b in zip(old['lines'], new['lines']):
        if changed(a, b) - {'cancelled'} or (a.get('cancelled') and not b.get('cancelled')):
            return 'A sent request can only have lines cancelled'
    return None


def check_payment(store, role, doc_id, old, new):
    if role != 'accounts':
        return 'Accounts only'
    if old is not None and new is not None and only_booking(old, new):
        return None
    if old is not None or new is None:
        return 'A confirmed payment can only be reversed by Admin'
    cost = store.get(f"costs/{new.get('costId')}")
    if not cost or cost.get('job') != new.get('job'):
        return 'Unknown cost line'
    request = store.get(f"requests/{new.get('requestId')}")
    if not request or not any(l.get('costId') == new.get('costId') and not l.get('cancelled') for l in request.get('lines', [])):
        return 'Payments are confirmed against a payment request'
    amount = num(new.get('amount'))
    if amount <= 0 or amount > num(cost.get('total')) - store.paid_on(new['costId']) + EPS:
        return 'More than is unpaid on the line'
    return None


def check_receipt(store, role, doc_id, old, new):
    if role not in ('sales', 'impl', 'accounts'):
        return 'Not allowed'
    if new is None:
        return 'Only Admin can delete receipts'
    job_id, stage_id = new.get('job'), new.get('stageId')
    job = store.get(f'jobs/{job_id}') if job_id else None
    stage = store.get(f'stages/{stage_id}') if stage_id else None
    if not job:
        return 'Unknown job'
    if not stage or stage.get('job') != job_id:
        return 'Unknown payment stage'
    amount = num(new.get('amount'))
    if amount <= 0:
        return 'Receipt amount must be greater than 0'
    if new.get('postedByRole') != (old or {}).get('postedByRole') \
            and new.get('postedByRole') not in (None, '', 'sales', 'impl', 'accounts', 'admin'):
        return 'Invalid poster role'
    open_bal = max(0.0, num(stage.get('amount')) - num(stage.get('receivedAmt')))
    if role in ('sales', 'impl'):
        if old is not None:
            return 'Posted receipts cannot be edited: ask Accounts or Admin'
        if new.get('status') != 'pending':
            return 'Posted receipts must start as pending'
        if new.get('postedByRole') != role:
            return 'Invalid poster role'
        if amount > open_bal + EPS:
            return 'More than the open stage balance'
        return None
    if old is None:
        if new.get('status') not in ('pending', 'approved'):
            return 'Invalid receipt status'
        cap = open_bal if new.get('status') == 'pending' else num(stage.get('amount'))
        if amount > cap + EPS:
            return 'More than the stage balance'
        return None
    if old.get('status') != 'pending' or new.get('status') not in ('approved', 'rejected'):
        return 'Only pending receipts can be approved or rejected'
    if new.get('job') != old.get('job') or new.get('stageId') != old.get('stageId') \
            or abs(amount - num(old.get('amount'))) > EPS:
        return 'Cannot change receipt job, stage, or amount during approval'
    return None
