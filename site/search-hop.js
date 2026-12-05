// /search moved to /browse (WS-19). Carries the query on, which a static redirect can't be trusted to do.
location.replace('/browse' + location.search + location.hash);
