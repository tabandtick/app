#!/usr/bin/env python3
"""Makes siri/Add a task.shortcut: the shortcut that "Hey Siri, add a task" runs.

It asks what to add, sends that to Tab & Tick's server (supabase/functions/voice) with
your key and today's date, and Siri says the answer. The key is asked for once, when
the shortcut is added. Signed by Apple, through the Mac's own `shortcuts sign`, so it
can be opened on any iPhone, iPad or Mac (needs a Mac signed in to iCloud).

    python3 tools/make-shortcut.py [function URL]
"""
import os
import plistlib
import subprocess
import sys
import tempfile
import uuid

URL = sys.argv[1] if len(sys.argv) > 1 else 'https://kmaekpihwhuzsbumlafb.supabase.co/functions/v1/voice'
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'siri', 'Add a task.shortcut')
HOLE = '￼'  # where a variable goes in a piece of text


def text(*parts):
    """Text with variables in it: parts are strings, or (action UUID, output name)."""
    string, attachments = '', {}
    for part in parts:
        if isinstance(part, str):
            string += part
        else:
            uid, name = part
            attachments['{%d, 1}' % len(string)] = (
                {'Type': 'CurrentDate'} if uid == 'now' else {'OutputUUID': uid, 'Type': 'ActionOutput', 'OutputName': name})
            string += HOLE
    return {'Value': {'string': string, 'attachmentsByRange': attachments}, 'WFSerializationType': 'WFTextTokenString'}


def dictionary(pairs):
    return {'Value': {'WFDictionaryFieldValueItems': [
        {'WFItemType': 0, 'WFKey': text(k), 'WFValue': v} for k, v in pairs]}, 'WFSerializationType': 'WFDictionaryFieldValue'}


def action(identifier, **parameters):
    return {'WFWorkflowActionIdentifier': identifier, 'WFWorkflowActionParameters': parameters}


key, said, day, answer = (str(uuid.uuid4()).upper() for _ in range(4))
shortcut = {
    'WFWorkflowClientVersion': '2607.0.2',
    'WFWorkflowMinimumClientVersion': 900,
    'WFWorkflowMinimumClientVersionString': '900',
    'WFWorkflowIcon': {'WFWorkflowIconStartColor': 2071128575, 'WFWorkflowIconGlyphNumber': 59511},
    'WFWorkflowTypes': [],
    'WFWorkflowInputContentItemClasses': [],
    'WFWorkflowHasShortcutInputVariables': False,
    'WFWorkflowImportQuestions': [{
        'ActionIndex': 0, 'Category': 'Parameter', 'ParameterKey': 'WFTextActionText', 'DefaultValue': '',
        'Text': 'Paste your key from Tab & Tick: in its account menu, choose Add tasks with Siri, then Make a key.',
    }],
    'WFWorkflowActions': [
        action('is.workflow.actions.gettext', UUID=key, WFTextActionText=''),  # your key
        action('is.workflow.actions.ask', UUID=said, WFAskActionPrompt='What’s the task?', WFInputType='Text'),
        action('is.workflow.actions.format.date', UUID=day, WFDateFormatStyle='Custom', WFDateFormat='yyyy-MM-dd',
               WFDate=text(('now', ''))),
        action('is.workflow.actions.downloadurl', UUID=answer, WFURL=URL, WFHTTPMethod='POST', ShowHeaders=True,
               WFHTTPHeaders=dictionary([('Authorization', text('Bearer ', (key, 'Text')))]),
               WFHTTPBodyType='JSON',
               WFJSONValues=dictionary([('text', text((said, 'Provided Input'))), ('today', text((day, 'Formatted Date')))])),
        action('is.workflow.actions.showresult', Text=text((answer, 'Contents of URL'))),  # Siri says it
    ],
}

with tempfile.TemporaryDirectory() as folder:
    unsigned = os.path.join(folder, 'Add a task.shortcut')
    with open(unsigned, 'wb') as f:
        plistlib.dump(shortcut, f, fmt=plistlib.FMT_BINARY)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    subprocess.run(['shortcuts', 'sign', '--mode', 'anyone', '--input', unsigned, '--output', OUT], check=True)
print('Made', OUT)
