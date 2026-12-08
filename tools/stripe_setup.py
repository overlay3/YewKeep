# One-time Stripe sandbox setup for Yewkeep. Reads the key from STRIPE_KEY; prints ids only, never secrets.
import os, json, urllib.request, urllib.parse
K = os.environ['STRIPE_KEY']; V = '2026-11-18.endive'
def call(method, path, params=None):
    def flat(d, pre=''):
        out = []
        for k, v in d.items():
            key = f'{pre}[{k}]' if pre else k
            if isinstance(v, dict): out += flat(v, key)
            elif isinstance(v, list):
                for i, x in enumerate(v):
                    out += flat(x, f'{key}[{i}]') if isinstance(x, dict) else [(f'{key}[{i}]', x)]
            else: out.append((key, v))
        return out
    data = urllib.parse.urlencode(flat(params or {})).encode() if method != 'GET' else None
    url = 'https://api.stripe.com/v1' + path + ('?' + urllib.parse.urlencode(flat(params or {})) if method == 'GET' and params else '')
    req = urllib.request.Request(url, data=data, method=method, headers={'Authorization': 'Bearer ' + K, 'Stripe-Version': V})
    try: return json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e: raise SystemExit(f'{method} {path}: {e.read().decode()[:400]}')
ids = {}
plans = {'cemetery': ('Yewkeep Cemetery', 'One cemetery of any size. Every feature, unlimited accounts.', 46800, 4900),
         'township': ('Yewkeep Township', 'Up to five cemeteries. Every feature, unlimited accounts, invoice billing.', 94800, 9900)}
for key, (name, desc, year, month) in plans.items():
    found = call('GET', '/products/search', {'query': f"metadata['plan']:'{key}'"})['data']
    prod = found[0] if found else call('POST', '/products', {'name': name, 'description': desc, 'tax_code': 'txcd_10103001', 'metadata': {'plan': key}})
    ids[key] = {'product': prod['id']}
    for interval, amt in (('year', year), ('month', month)):
        lk = f'yewkeep_{key}_{interval}'
        ex = call('GET', '/prices', {'lookup_keys': [lk], 'active': 'true'})['data']
        if ex and ex[0]['unit_amount'] == amt: pid = ex[0]['id']
        else:
            pid = call('POST', '/prices', {'product': prod['id'], 'currency': 'usd', 'unit_amount': amt, 'recurring': {'interval': interval}, 'tax_behavior': 'exclusive', 'lookup_key': lk, 'transfer_lookup_key': 'true', 'nickname': f'{name}, {"yearly" if interval == "year" else "monthly"}'})['id']
        ids[key][interval] = pid
portal = call('POST', '/billing_portal/configurations', {
    'business_profile': {'headline': 'Manage your Yewkeep plan, payment method and invoices.'},
    'default_return_url': 'https://app.yewkeep.com/#billing',
    'features': {
        'customer_update': {'enabled': 'true', 'allowed_updates': ['email', 'address', 'tax_id']},
        'invoice_history': {'enabled': 'true'},
        'payment_method_update': {'enabled': 'true'},
        'subscription_cancel': {'enabled': 'true', 'mode': 'at_period_end', 'cancellation_reason': {'enabled': 'true', 'options': ['too_expensive', 'missing_features', 'switched_service', 'unused', 'other']}},
        'subscription_update': {'enabled': 'true', 'default_allowed_updates': ['price'], 'proration_behavior': 'create_prorations',
            'products': [{'product': ids[k]['product'], 'prices': [ids[k]['year'], ids[k]['month']]} for k in plans]},
    }})
ids['portal'] = portal['id']
json.dump(ids, open('/tmp/stripe_ids.json', 'w'), indent=1); print(json.dumps(ids, indent=1))
