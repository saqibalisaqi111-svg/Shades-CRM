"""Who may write what for Shades Oman CRM. Every write passes through check() on the server.

role: 'admin' | 'sales' | 'impl' | 'accounts' | None
old: stored document or None; new: document as it would be stored, or None for delete.
Returns None if allowed, otherwise a short reason shown to the user.
"""
import math
import re

STAMPS = {'byId', 'byName', 'at'}
ACTOR_FIELDS = ('byId', 'bookedById', 'costingById', 'closedById', 'tallyCogsById', 'gateById',
                'postedById', 'approvedById', 'varianceById')
MONEY = ('sale', 'amount', 'ex', 'vat', 'total', 'qty', 'rate', 'receivedAmt', 'tallyCogs',
         'fabDays', 'paintDays', 'opening', 'varianceBooked', 'originalBudget', 'paidAmt')
EPS = 0.0005

SALE_CHANNELS = ('commercial_admin', 'sales_admin', 'standard')
JOB_CATEGORIES = ('Commercial Projects', 'Events', 'Residential', '3rd Party Goods', 'General')
ITEM_CATS = ('inhouse', 'thirdparty', 'showroom', 'svc_in', 'svc_out')
DRAWING_KINDS = ('technical', 'site')
JOB_STATUSES = {
    'Awaiting Costing', 'Costed / Material Order', 'In Fabrication', 'In Painting / Coating',
    'Ready for Delivery', 'Delivered', 'In Installation', 'Installed / Handover', 'On Hold', 'Completed',
}

STATUS_UPDATE_FIELDS = {'jobStatus', 'jobStatusAt', 'implRemarks', 'statusLog'}
INSTALL_OVERRIDE_FIELDS = {'installOverride', 'installOverrideAt', 'installOverrideById', 'installOverrideByName', 'installOverrideReason'}
SALES_JOB = {'cust', 'phone', 'loc', 'desc', 'sale', 'tally', 'saleChannel', 'jobCategory', 'items', 'drawings'} | STATUS_UPDATE_FIELDS | STAMPS
SALES_BOOKING = SALES_JOB | {'job', 'group', 'status', 'statusManual', 'progress', 'costingPending', 'crmOnly', 'bookedAt', 'bookedById'}
IMPL_JOB = {'costingPending', 'costingDoneAt', 'costingById', 'recostAt', 'firstCostedAt', 'costRevs',
            'deliveryDate', 'fabDays', 'paintDays', 'fabDoneAt', 'paintDoneAt',
            'deliveredAt', 'deliveredManual', 'installedAt', 'startOn', 'drawings', 'materialOrderedAt'} | STATUS_UPDATE_FIELDS | INSTALL_OVERRIDE_FIELDS
IMPL_CLOSED_JOB = {'deliveryDate', 'startOn', 'deliveredAt', 'deliveredManual', 'implRemarks', 'statusLog'}
ACCOUNTS_STAGE = {'receivedAmt', 'receivedDate', 'tallyMiss', 'cashbookId', 'cashbookName', 'receivedByName'} | STAMPS
VARIANCE_COST_FIELDS = {'varianceBooked', 'varianceAt', 'varianceById'}

CASHBOOK_TYPES = ('Cash', 'Bank', 'Petty Cash', 'Other')
EXTRA_KINDS = ('material', 'delivery', 'fixing', 'other')

DEFAULT_ROLE_OPTS = {
    'sales': ('sale', 'extra', 'status', 'postReceipt'),
    'impl': ('seeCost', 'viewRequests', 'viewCash', 'viewSuppliers', 'viewMaterials',
             'cost', 'extra', 'status', 'stage', 'request', 'postReceipt', 'master', 'export'),
    'accounts': ('seeCost', 'viewRequests', 'viewCash', 'viewSuppliers',
                 'pay', 'postReceipt', 'receipt', 'tally', 'variance', 'cash', 'export'),
}


def has_opt(store, role, opt):
    if role == 'admin':
        return True
    if role not in DEFAULT_ROLE_OPTS:
        return False
    settings = store.get('meta/settings') or {}
    ro = settings.get('roleOptions')
    if isinstance(ro, dict) and isinstance(ro.get(role), list):
        return opt in ro[role]
    if role == 'sales' and opt == 'seeCost':
        return bool(settings.get('salesSeesCost'))
    return opt in DEFAULT_ROLE_OPTS[role]

OTHER_CATS = {
    'transport', 'crane', 'scaffolding & equipment rental', 'food', 'fuel',
    'commission', '3rd party goods (finished)',
    'transport / crane', 'food and fuel',
}
PAINT_CATS = {
    'powder coating', 'epoxy / spray painting', 'primer & anti-rust coating',
    'powder coating / painting',
}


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


def unpaid_on_cost(store, cost_id, cost):
    """Open balance on a cost line after payments AND booked cost variance."""
    return max(0.0, num(cost.get('total')) - store.paid_on(cost_id) - num(cost.get('varianceBooked')))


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


def _peek(store, path):
    fn = getattr(store, 'peek', None)
    return fn(path) if fn else store.get(path)


def valid_sale_channels(store):
    settings = (_peek(store, 'meta/settings') or {}) if store else {}
    sc = settings.get('saleChannels')
    if isinstance(sc, list) and sc:
        keys = {c['key'] for c in sc if isinstance(c, dict) and isinstance(c.get('key'), str) and c['key'].strip()}
        if keys:
            return keys
    return set(SALE_CHANNELS)


def valid_sale_cats(store):
    settings = (_peek(store, 'meta/settings') or {}) if store else {}
    sc = settings.get('saleCategories')
    if isinstance(sc, list) and sc:
        keys = {c['key'] for c in sc if isinstance(c, dict) and isinstance(c.get('key'), str) and c['key'].strip()}
        if keys:
            return keys
    return set(ITEM_CATS)


def validate_job(new, store=None):
    allowed_ch = valid_sale_channels(store)
    allowed_cats = valid_sale_cats(store)
    if new.get('saleChannel') not in (None, '') and new.get('saleChannel') not in allowed_ch:
        return 'Invalid sale channel'
    if new.get('jobCategory') not in (None, '') and new.get('jobCategory') not in JOB_CATEGORIES:
        return 'Invalid job category'
    if new.get('jobStatus') not in (None, '') and new.get('jobStatus') not in JOB_STATUSES:
        return 'Invalid job status'
    items = new.get('items')
    if items is not None:
        if not isinstance(items, list):
            return 'Sales lines must be a list'
        for item in items:
            if not isinstance(item, dict) or not isinstance(item.get('product'), str) \
                    or not item['product'].strip() or len(item['product']) > 100:
                return 'Invalid product in sales lines'
            if item.get('category') not in (None, '') and item.get('category') not in allowed_cats:
                return 'Invalid sales line category'
            for k in ('itemName', 'supplier', 'variation', 'customSpec', 'narration', 'note'):
                if item.get(k) is not None and not isinstance(item.get(k), str):
                    return f'Sales line {k} must be text'
            for k in ('qty', 'rate', 'discount', 'amount'):
                if item.get(k) not in (None, '') and not is_nonneg(item.get(k)):
                    return f'Sales line {k} must be a number, 0 or more'
    return validate_drawings(new.get('drawings'))


def check_status_log_append(old, new):
    before = (old or {}).get('statusLog') or []
    after = (new or {}).get('statusLog') or []
    if not isinstance(after, list):
        return 'Status log must be a list'
    if len(after) < len(before) or after[:len(before)] != before:
        return 'Job log history cannot be rewritten'
    if any(not isinstance(e, dict) for e in after[len(before):]):
        return 'Invalid job log entry'
    return None


def cost_element(cost):
    el = cost.get('element')
    if el in ('fab', 'paint', 'other'):
        return el
    cat = str(cost.get('cat') or '').strip().lower()
    return 'paint' if cat in PAINT_CATS else 'other' if cat in OTHER_CATS else 'fab'


def pending_receipts_for_job(store, job_id):
    return store.pending_receipts_for_job(job_id)


def pending_receipt_sum_for_stage(store, stage_id, exclude_id=None):
    return store.pending_sum_for_stage(stage_id, exclude_id=exclude_id)


def check_receipt_hygiene(store, coll, doc_id, old, new):
    if coll == 'jobs' and new is not None:
        if new.get('closed') and not (old or {}).get('closed') and pending_receipts_for_job(store, doc_id):
            return 'Approve or reject pending receipts before closing this job'
        if new.get('jobStatus') == 'Completed' and not new.get('closed') and new.get('jobStatus') != (old or {}).get('jobStatus'):
            return 'Use Close Job after installation and receipts to mark a job Completed'
        if old is not None and doc_id != 'GEN' and new.get('sale') != old.get('sale'):
            recv = sum(num(s.get('receivedAmt')) for s in store.by_job('stages', doc_id).values())
            if num(new.get('sale')) < recv - EPS:
                return 'Sale amount cannot be less than what was already received'
    elif coll == 'stages':
        pend_amt = pending_receipt_sum_for_stage(store, doc_id)
        if new is None:
            if num((old or {}).get('receivedAmt')) > EPS:
                return 'This stage has a receipt'
            if pend_amt > EPS:
                return 'This stage has pending receipts waiting approval'
        else:
            amt_changed = old is None or num(new.get('amount')) != num((old or {}).get('amount'))
            if amt_changed and num(new.get('amount')) < num(new.get('receivedAmt')) + pend_amt - EPS:
                return 'The stage cannot be less than received plus pending receipts'
            jid = new.get('job') or (old or {}).get('job')
            job = _peek(store, f'jobs/{jid}') if jid and jid != 'GEN' else None
            if job is not None:
                job_sale = num(job.get('sale'))
                others = [s for sid, s in store.by_job('stages', jid).items() if sid != doc_id]
                other_recv = sum(num(s.get('receivedAmt')) for s in others)
                if other_recv + num(new.get('receivedAmt')) > job_sale + EPS:
                    return 'Total received cannot exceed the job sale amount'
                if amt_changed:
                    other_amt = sum(num(s.get('amount')) for s in others)
                    if other_amt + num(new.get('amount')) > job_sale + EPS:
                        return 'Payment stages cannot exceed the job sale amount'
    elif coll == 'costs':
        paid = store.paid_on(doc_id)
        open_req = store.open_requested_on(doc_id)
        if new is None:
            if paid > EPS:
                return 'This line has payments'
            if open_req > EPS:
                return 'This line has an open payment request — cancel it first'
        elif num(new.get('total')) < paid + num(new.get('varianceBooked')) + open_req - EPS:
            return 'Cannot go below paid, variance, and open requested amounts'
    elif coll == 'receipts' and new is not None:
        if old is None or new.get('status') == 'approved':
            job = _peek(store, f"jobs/{new.get('job')}") if new.get('job') else None
            if job and job.get('closed'):
                return 'Cannot post or approve a receipt on a closed job'
        stage_id = new.get('stageId')
        stage = _peek(store, f'stages/{stage_id}') if stage_id else None
        if old is None and stage:
            stage_amt = num(stage.get('amount'))
            recv_amt = num(stage.get('receivedAmt'))
            pend_amt = pending_receipt_sum_for_stage(store, stage_id, exclude_id=doc_id)
            if new.get('status') == 'approved':
                if recv_amt + pend_amt > stage_amt + EPS or num(new.get('amount')) > stage_amt - pend_amt + EPS:
                    return 'Pending receipt(s) already posted on this stage — approve or reject them first' if pend_amt > EPS else 'More than the open stage balance'
            else:
                avail = max(0.0, stage_amt - recv_amt - pend_amt)
                if num(new.get('amount')) > avail + EPS:
                    return 'Pending receipt(s) already posted on this stage — approve or reject them first' if pend_amt > EPS else 'More than the open stage balance'
        elif old is not None and new.get('status') == 'approved' and stage:
            stage_amt = num(stage.get('amount'))
            recv_amt = num(stage.get('receivedAmt'))
            other_pend = pending_receipt_sum_for_stage(store, stage_id, exclude_id=doc_id)
            if recv_amt + other_pend > stage_amt + EPS:
                return 'Pending receipt(s) already posted on this stage — approve or reject them first' if other_pend > EPS else 'More than the open stage balance'
    elif coll == 'requests' and old is None and new is not None:
        lines = new.get('lines')
        if is_records(lines):
            for line in lines:
                if line.get('cancelled'):
                    continue
                cid = line.get('costId')
                cost = _peek(store, f'costs/{cid}') if cid else None
                if not cost:
                    continue
                amount = num(line.get('amount'))
                unpaid = unpaid_on_cost(store, cid, cost)
                if amount <= 0 or amount > unpaid + EPS:
                    return 'More than is unpaid on the line'
                if amount > unpaid - store.open_requested_on(cid) + EPS:
                    return 'This money is already on another payment request'
    elif coll == 'payments' and old is None and new is not None:
        cost_id, req_id = new.get('costId'), new.get('requestId')
        cost = _peek(store, f'costs/{cost_id}') if cost_id else None
        req = _peek(store, f'requests/{req_id}') if req_id else None
        if cost:
            amount = num(new.get('amount'))
            if amount <= 0 or amount > unpaid_on_cost(store, cost_id, cost) + EPS:
                return 'More than is unpaid on the line'
            req_line = next((l for l in (req.get('lines', []) if req else ())
                             if l.get('costId') == cost_id and not l.get('cancelled')), None)
            if req_line:
                req_rem = max(0.0, num(req_line.get('amount')) - store.paid_on_req_line(req_id, cost_id))
                if amount > req_rem + EPS:
                    return 'More than remaining on this payment request line'
    return None


def check(store, user_id, role, coll, doc_id, old, new):
    deleting = new is None
    if coll == 'members':
        return None if (role == 'admin' or (doc_id == user_id and old is None and not deleting)) else 'Not allowed'
    if role is None:
        return 'You have no role yet'
    if role == 'admin':
        if coll == 'jobs' and old is None and not deleting and doc_id != 'GEN':
            if store.job_exists_ci(doc_id) or (new.get('job') and store.job_exists_ci(str(new['job']))):
                return 'Sales / Job number already exists. Duplicate sales numbers are not allowed.'
        hyg = check_receipt_hygiene(store, coll, doc_id, old, new)
        if hyg:
            return hyg
        return None
    if coll == 'log':
        return None if old is None and not deleting else 'The activity log cannot be changed'
    if coll == 'roles':
        return 'Admin only'
    if coll == 'meta':
        if has_opt(store, role, 'master') and doc_id == 'settings' and not deleting:
            diff = changed(old, new)
            if diff <= {'productCatalog', 'costCategories', 'saleCategories', 'materialCategories'}:
                ok_pc = 'productCatalog' not in diff or isinstance(new.get('productCatalog'), list)
                ok_cc = all(
                    k not in diff or (
                        new.get(k) is None or (
                            isinstance(new.get(k), list)
                            and len(new[k]) > 0
                            and all(isinstance(x, str) and x.strip() for x in new[k])
                        )
                    )
                    for k in ('costCategories', 'materialCategories')
                )
                ok_sc = 'saleCategories' not in diff or (
                    isinstance(new.get('saleCategories'), list)
                    and len(new['saleCategories']) > 0
                    and all(
                        isinstance(x, dict)
                        and isinstance(x.get('key'), str) and x['key'].strip()
                        and isinstance(x.get('label'), str) and x['label'].strip()
                        and isinstance(x.get('needSupplier', False), bool)
                        for x in new['saleCategories']
                    )
                )
                if ok_pc and ok_cc and ok_sc:
                    return None
        return 'Admin only'

    if not deleting:
        for field in MONEY:
            value = new.get(field)
            if value not in (None, '') and value != (old or {}).get(field) and not is_nonneg(value):
                return f'{field} must be a number, 0 or more'

    if coll in ('cash', 'cashbooks'):
        if not has_opt(store, role, 'cash') or deleting:
            return 'Not allowed: Payment Ledger permission required'
        if coll == 'cashbooks' and new.get('type') != (old or {}).get('type') and new.get('type') not in (None, '') + CASHBOOK_TYPES:
            return 'Unknown payment ledger type'
        return None
    if coll == 'suppliers':
        adding = (has_opt(store, role, 'sale') or has_opt(store, role, 'master')) and old is None and not deleting
        if not adding and (not has_opt(store, role, 'master') or deleting):
            return 'Not allowed: Master permission required'
        return None if isinstance(new.get('name'), str) and new['name'].strip() else 'Type the supplier name'
    if coll == 'materials':
        return None if has_opt(store, role, 'master') else 'Not allowed: Master permission required'
    fn = {
        'jobs': check_job, 'stages': check_stage, 'costs': check_cost,
        'requests': check_request, 'payments': check_payment, 'receipts': check_receipt,
        'extras': check_extra, 'variances': check_variance,
    }.get(coll)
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
        if cost_element(c) != 'other' and unpaid_on_cost(store, cost_id, c) > EPS:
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
    if job_id == 'GEN' and old is None and (has_opt(store, role, 'extra') or has_opt(store, role, 'cost')):
        ok = set(new) <= {'job', 'cust', 'group', 'status', 'statusManual'} | STAMPS and new.get('job') == 'GEN' \
            and new.get('group') == 'overhead'
        return None if ok else 'Not allowed'
    if old is None and job_id != 'GEN':
        if store.job_exists_ci(job_id) or (new.get('job') and store.job_exists_ci(str(new['job']))):
            return 'Sales / Job number already exists. Duplicate sales numbers are not allowed.'
    if 'statusLog' in diff:
        err = check_status_log_append(old, new)
        if err:
            return err
    if 'jobStatus' in diff and new.get('jobStatus') not in (None, '') and new.get('jobStatus') not in JOB_STATUSES:
        return 'Invalid job status'
    hyg = check_receipt_hygiene(store, 'jobs', job_id, old, new)
    if hyg:
        return hyg
    if old is None:
        if not has_opt(store, role, 'sale'):
            return 'Not allowed: Sale booking permission required'
        if not new.get('bookedAt') or set(new) - SALES_BOOKING or new.get('tally') is not None \
                or new.get('job') not in (None, job_id):
            return 'A new sale starts as a provisional booking'
        return validate_job(new, store)

    allowed = set()
    if has_opt(store, role, 'status') and not old.get('closed'):
        allowed |= STATUS_UPDATE_FIELDS
    if has_opt(store, role, 'sale') and old.get('bookedAt') and not old.get('closed') \
            and not old.get('costingDoneAt') and not old.get('recostAt'):
        allowed |= SALES_JOB
    if has_opt(store, role, 'cost') and not old.get('closed'):
        allowed |= {'costingPending', 'costingDoneAt', 'costingById', 'recostAt', 'firstCostedAt', 'costRevs', 'drawings'}
    if has_opt(store, role, 'stage'):
        allowed |= (IMPL_CLOSED_JOB if old.get('closed') else (IMPL_JOB - {'costingPending', 'costingDoneAt', 'costingById', 'recostAt', 'firstCostedAt', 'costRevs'}))
    if has_opt(store, role, 'tally'):
        allowed |= {'tally', 'tallyCogs', 'tallyCogsById', 'tallyCogsAt'}
    if has_opt(store, role, 'variance'):
        allowed |= {'statusLog'}
    if has_opt(store, role, 'receipt'):
        allowed |= {'tally', 'closed', 'status', 'statusManual', 'closedAt', 'closedById', 'statusLog'}
        if new.get('closed'):
            allowed |= {'jobStatus', 'jobStatusAt'}
    if not allowed or diff - allowed:
        if diff & SALES_JOB and old.get('costingDoneAt') and has_opt(store, role, 'sale'):
            return 'The sale is locked once costing is submitted: ask Admin'
        return 'Not a field your role can change'

    if diff & (SALES_JOB - STATUS_UPDATE_FIELDS - {'drawings'}) and ('tally' in diff and new.get('tally') is not None) and not has_opt(store, role, 'tally') and not has_opt(store, role, 'receipt'):
        return 'Not allowed to change tally balance'
    if diff & (SALES_JOB - {'drawings'}):
        err = validate_job(new, store)
        if err:
            return err
    if 'drawings' in diff:
        err = validate_drawings(new.get('drawings'))
        if err:
            return err
    if diff & {'fabDoneAt', 'paintDoneAt', 'installedAt', 'materialOrderedAt'} and any(f in diff and old.get(f) for f in ('fabDoneAt', 'paintDoneAt', 'installedAt', 'materialOrderedAt')):
        return 'Only Admin can undo a completed stage'
    if 'deliveredAt' in diff and old.get('deliveredAt') and not old.get('deliveredManual'):
        return 'Only Admin can change a recorded delivery'
    if not old.get('closed'):
        if 'deliveredAt' in diff and new.get('deliveredAt') and not delivery_unlocked(store, job_id, new):
            return 'Delivery needs the lines paid or a committed delivery date'
        if 'jobStatus' in diff and new.get('jobStatus') in ('In Installation', 'Installed / Handover'):
            if not install_allowed(store, job_id, old):
                if not (has_opt(store, role, 'stage') and bool(new.get('installOverride'))):
                    return 'Installation requires client receipts (only Implementation or Admin can override)'
        if 'installedAt' in diff and new.get('installedAt'):
            is_override = has_opt(store, role, 'stage') and bool(new.get('installOverride'))
            if not new.get('deliveredAt') and not is_override:
                return 'Mark the delivery first'
            if not install_allowed(store, job_id, old) and not is_override:
                return 'Installation is waiting for client receipts'
    if 'startOn' in diff and old.get('bookedAt'):
        return 'The start date of a booked job is its booking date'
    if 'costRevs' in diff:
        before, after = old.get('costRevs') or [], new.get('costRevs') or []
        if not isinstance(after, list):
            return 'Invalid re-costing entry'
        if len(after) < len(before) or after[:max(len(before) - 1, 0)] != before[:max(len(before) - 1, 0)]:
            return 'Re-costing history cannot be rewritten'
        for rev in after[max(len(before) - 1, 0):]:
            if not isinstance(rev, dict) or type(rev.get('no')) is not int or rev['no'] < 1 \
                    or not isinstance(rev.get('reason', ''), str) or not is_records(rev.get('lines', [])):
                return 'Invalid re-costing entry'
    if 'costingDoneAt' in diff and old.get('costingDoneAt') and not new.get('costingDoneAt'):
        before, after = old.get('costRevs') or [], new.get('costRevs') or []
        if not (new.get('recostAt') and len(after) > len(before)):
            return 'Reopen a submitted cost sheet with Re-cost'
    if old.get('closed') and diff & {'closed', 'status', 'closedAt', 'closedById'}:
        return 'Only Admin can reopen a job'
    if 'closed' in diff:
        if not old.get('installedAt'):
            return 'Install the job before closing it'
        if client_balance(store, job_id, new) > EPS:
            return 'Client money is still open on this job'
    return None


def check_stage(store, role, doc_id, old, new):
    job_id = (new or old or {}).get('job')
    job = _peek(store, f'jobs/{job_id}') if job_id else None
    if not job:
        return 'Unknown job'
    hyg = check_receipt_hygiene(store, 'stages', doc_id, old, new)
    if hyg:
        return hyg
    if old is not None and new is not None and (changed(old, new) <= ACCOUNTS_STAGE) and has_opt(store, role, 'receipt'):
        if num(new.get('receivedAmt')) < num(old.get('receivedAmt')) - EPS:
            return 'Only Admin can undo a receipt'
        if num(new.get('receivedAmt')) > num(old.get('amount')) + EPS:
            return 'More than the stage amount'
        return None
    if has_opt(store, role, 'sale'):
        if not job.get('bookedAt') or job.get('closed') or job.get('costingDoneAt') or job.get('recostAt'):
            if old is None or new is None or changed(old, new) - ({'gate', 'gateById'} | STAMPS):
                return 'Payment stages are locked: ask Admin'
            return None
        if new is None:
            return None
        if old and old.get('job') != new.get('job'):
            return 'A stage cannot move to another job'
        if any(num(new.get(f)) != num((old or {}).get(f)) for f in ('receivedAmt', 'tallyMiss')) \
                or new.get('receivedDate') != (old or {}).get('receivedDate'):
            return 'Only Accounts records receipts'
        if num(new.get('amount')) < num(new.get('receivedAmt')) - EPS:
            return 'The stage cannot be less than what was received'
        return None
    return 'Not allowed'


def check_extra(store, role, doc_id, old, new):
    if not has_opt(store, role, 'extra'):
        return 'Not allowed: Extra cost permission required'
    if new is None or (old is not None and (old.get('costId') or changed(old, new) != {'costId'})):
        return 'The extra cost log cannot be changed'
    if old is None:
        if not _peek(store, f"jobs/{new.get('job')}"):
            return 'Unknown job'
        if new.get('kind') not in EXTRA_KINDS or not isinstance(new.get('desc'), str) or not new['desc'].strip():
            return 'Say what extra is needed'
        if not new.get('costId'):
            return None
    cost = _peek(store, f"costs/{new.get('costId')}")
    if not cost or not cost.get('extra') or cost.get('job') != new.get('job') \
            or (old is not None and cost.get('extraId') != doc_id):
        return 'Unknown extra cost line'
    return None


def check_cost(store, role, doc_id, old, new):
    if old and new:
        diff = changed(old, new)
        if diff and diff <= VARIANCE_COST_FIELDS:
            if not has_opt(store, role, 'variance'):
                return 'Only Accounts or Admin books cost variances'
            job = _peek(store, f"jobs/{old.get('job')}")
            if not job or not (job.get('closed') or job.get('installedAt')):
                return 'Cost variance can only be booked on completed or closed jobs'
            old_var = num(old.get('varianceBooked'))
            new_var = num(new.get('varianceBooked'))
            if new_var < old_var - EPS:
                return 'Only Admin can reverse a cost variance'
            waiting = store.open_requested_on(doc_id)
            max_var = num(old.get('total')) - store.paid_on(doc_id) - waiting
            if new_var > max_var + EPS:
                return 'Variance cannot exceed unpaid balance without an open payment request'
            return None
    if new and any(new.get(k) is not None and new.get(k) != (old or {}).get(k) for k in VARIANCE_COST_FIELDS):
        return 'Only Accounts or Admin books cost variances'
    if new:
        for k in ('narration', 'remark'):
            if new.get(k) is not None and not isinstance(new.get(k), str):
                return f'Cost line {k} must be text'
    adding_extra = old is None and new is not None and new.get('extra') is True
    if adding_extra:
        if not (has_opt(store, role, 'extra') or has_opt(store, role, 'cost')):
            return 'Not allowed: Extra cost permission required'
    elif not has_opt(store, role, 'cost'):
        return 'Not allowed: Costing permission required'
    extra = adding_extra or bool(old and old.get('extra') and (new is None or new.get('extra') is True))
    job_id = (new or old).get('job')
    job = _peek(store, f'jobs/{job_id}')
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
    return check_receipt_hygiene(store, 'costs', doc_id, old, new)


def check_variance(store, role, doc_id, old, new):
    if not has_opt(store, role, 'variance'):
        return 'Not allowed: Cost variance permission required'
    if old is not None or new is None:
        return 'Only Admin can reverse a cost variance'
    job_id = new.get('job')
    job = _peek(store, f'jobs/{job_id}') if job_id else None
    if not job:
        return 'Unknown job'
    if not (job.get('closed') or job.get('installedAt')):
        return 'Cost variance can only be booked on completed or closed jobs'
    amount = num(new.get('amount'))
    if amount <= 0:
        return 'Variance amount must be greater than 0'
    lines = new.get('lines')
    if not is_records(lines) or not lines:
        return 'Select at least one unpaid cost line'
    total_lines = 0.0
    for line in lines:
        cid = line.get('costId')
        cost = _peek(store, f'costs/{cid}') if cid else None
        if not cost or cost.get('job') != job_id:
            return 'Unknown cost line for this job'
        v_amt = num(line.get('varianceAmt'))
        if v_amt <= 0:
            return 'Each variance line must be greater than 0'
        total_lines += v_amt
    if abs(total_lines - amount) > EPS:
        return 'Variance total must match the sum of its lines'
    return None


def check_request(store, role, doc_id, old, new):
    if not has_opt(store, role, 'request') or new is None:
        return 'Not allowed: Payment request permission required'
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
        for line in lines:
            cid = line.get('costId')
            cost = _peek(store, f'costs/{cid}')
            if not cost or cost.get('job') != line.get('job'):
                return 'Unknown cost line'
            amount = num(line.get('amount'))
            unpaid = unpaid_on_cost(store, cid, cost)
            if amount <= 0 or amount > unpaid + EPS:
                return 'More than is unpaid on the line'
            if amount > unpaid - store.open_requested_on(cid) + EPS:
                return 'This money is already on another payment request'
        return None
    if changed(old, new) - {'lines'} or not is_records(new.get('lines')) or len(new['lines']) != len(old.get('lines') or []):
        return 'A sent request can only have lines cancelled'
    for a, b in zip(old['lines'], new['lines']):
        if changed(a, b) - {'cancelled'} or (a.get('cancelled') and not b.get('cancelled')):
            return 'A sent request can only have lines cancelled'
    return None


def check_payment(store, role, doc_id, old, new):
    if not has_opt(store, role, 'pay'):
        return 'Not allowed: Payment permission required'
    if old is not None or new is None:
        return 'A confirmed payment can only be reversed by Admin'
    cost_id, req_id = new.get('costId'), new.get('requestId')
    cost = _peek(store, f'costs/{cost_id}')
    if not cost or cost.get('job') != new.get('job'):
        return 'Unknown cost line'
    request = _peek(store, f'requests/{req_id}')
    req_line = next((l for l in (request.get('lines', []) if request else ())
                     if l.get('costId') == cost_id and not l.get('cancelled')), None)
    if not req_line:
        return 'Payments are confirmed against a payment request'
    amount = num(new.get('amount'))
    if amount <= 0 or amount > unpaid_on_cost(store, cost_id, cost) + EPS:
        return 'More than is unpaid on the line'
    req_rem = max(0.0, num(req_line.get('amount')) - store.paid_on_req_line(req_id, cost_id))
    if amount > req_rem + EPS:
        return 'More than remaining on this payment request line'
    return None


def check_receipt(store, role, doc_id, old, new):
    can_rec = has_opt(store, role, 'receipt')
    can_post = has_opt(store, role, 'postReceipt') or can_rec
    if not can_post:
        return 'Not allowed'
    if new is None:
        return 'Only Admin can delete receipts'
    job_id, stage_id = new.get('job'), new.get('stageId')
    job = _peek(store, f'jobs/{job_id}') if job_id else None
    stage = _peek(store, f'stages/{stage_id}') if stage_id else None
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
    hyg = check_receipt_hygiene(store, 'receipts', doc_id, old, new)
    if hyg:
        return hyg
    if not can_rec:
        if old is not None:
            return 'Posted receipts cannot be edited: ask Accounts or Admin'
        if new.get('status') != 'pending':
            return 'Posted receipts must start as pending'
        if new.get('postedByRole') != role:
            return 'Invalid poster role'
        return None
    if old is None:
        if new.get('status') not in ('pending', 'approved'):
            return 'Invalid receipt status'
        return None
    if old.get('status') != 'pending' or new.get('status') not in ('approved', 'rejected'):
        return 'Only pending receipts can be approved or rejected'
    if new.get('job') != old.get('job') or new.get('stageId') != old.get('stageId') \
            or abs(amount - num(old.get('amount'))) > EPS:
        return 'Cannot change receipt job, stage, or amount during approval'
    return None
