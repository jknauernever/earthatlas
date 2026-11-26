import ee, google.auth
creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/earthengine','https://www.googleapis.com/auth/cloud-platform'])
ee.Initialize(creds, project='earthatlas')
